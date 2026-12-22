import * as path from 'node:path';
import { env } from '@mera/config';
import type { Database } from '@mera/db';
import {
  calculatorTool,
  createBuiltinToolSource,
  createDiscoveryTools,
  createFilesystemTools,
  FILESYSTEM_WRITE_TOOLS,
} from '@mera/builtin-tools';
import type { DiscoveryController } from '@mera/builtin-tools';
import { ToolRuntime } from '@mera/tool-runtime';
import type { ToolGrant } from '@mera/tool-runtime';
import { ToolRegistry } from '@mera/tools';
import type {
  ToolDefinition,
  ToolDescriptor,
  ToolExecuteResult,
  ToolPermission,
  ToolSource,
} from '@mera/tools';
import { createToolTransport } from '@mera/agent-runtime';
import type { ToolTransport } from '@mera/agent-runtime';
import { withToolSpan } from '@mera/observability';
import type { ToolSpanContext } from '@mera/observability';
import { currentTimeTool } from '../../modules/agent-runtime/builtins';
import {
  parseConnectorGrants,
  resolveConnectorSources,
  resolveEnabledConnectorSources,
  type ResolvedConnectorGrant,
} from '../../services/connector';

export const BUILTIN_SOURCE_ID = 'builtin';

/** Builtin names that switch the turn into progressive-disclosure mode. */
export const DISCOVERY_TOOL_NAMES = ['search_tools', 'get_tool_details', 'activate_tools'] as const;

export interface ResolvedTurnTools {
  /** Tools exposed to the model immediately (always-on or explicitly granted). */
  definitions: ToolDefinition[];
  /** Hidden tools the model can activate via `activate_tools`. */
  discoverableDefinitions: ToolDefinition[];
  descriptors: ToolDescriptor[];
  approvalPredicate: (call: { name: string }) => boolean;
}

function builtinPermission(name: string): ToolPermission {
  if (FILESYSTEM_WRITE_TOOLS.has(name)) {
    return env.filesystem.writeApproval ? 'needs_approval' : 'auto';
  }
  return 'auto';
}

/**
 * Builtin tools available to every user: calculator, clock, sandboxed
 * filesystem and the discovery tools. The discovery catalog is a shared array
 * filled by `resolveTurnTools` once every source has been listed.
 */
export function createServerBuiltinSource(
  userId: string,
  discoveryCatalog: ToolDescriptor[] = [],
): ToolSource {
  const definitions: ToolDefinition[] = [calculatorTool, currentTimeTool];
  if (env.filesystem.enabled) {
    const rootDir = path.resolve(env.filesystem.workspaceRoot, userId);
    definitions.push(
      ...createFilesystemTools({
        rootDir,
        maxReadBytes: env.filesystem.maxReadBytes,
        maxWriteBytes: env.filesystem.maxWriteBytes,
        maxGrepMatches: env.filesystem.maxGrepMatches,
        maxListEntries: env.filesystem.maxListEntries,
      }),
    );
  }
  const controller: DiscoveryController = {
    listCatalog: () => discoveryCatalog,
    activate: () => {},
  };
  definitions.push(...createDiscoveryTools(controller));
  const permissions: Record<string, ToolPermission> = {};
  for (const definition of definitions) {
    permissions[definition.name] = builtinPermission(definition.name);
  }
  return createBuiltinToolSource(definitions, { id: BUILTIN_SOURCE_ID, permissions });
}

/** Tools every agent can be granted; the runtime never includes concrete tools. */
export function createServerToolRegistry(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(calculatorTool);
  registry.register(currentTimeTool);
  return registry;
}

export const defaultServerToolRegistry = createServerToolRegistry();

function registryFromDefinitions(definitions: readonly ToolDefinition[]): ToolRegistry {
  const registry = new ToolRegistry();
  for (const definition of definitions) registry.register(definition);
  return registry;
}

/**
 * Wraps each definition in a metadata-only OTel tool span, then exposes the
 * definitions through the runtime's tool transport (unknown tools and thrown
 * errors become error results).
 */
export function createDefinitionToolTransport(
  definitions: readonly ToolDefinition[],
  telemetry: ToolSpanContext = {},
): ToolTransport {
  const wrapped = definitions.map<ToolDefinition>((definition) => ({
    ...definition,
    execute: (args, context) =>
      withToolSpan(definition.name, telemetry, async () => definition.execute(args, context)),
  }));
  return createToolTransport(registryFromDefinitions(wrapped));
}

/** Legacy entrypoint: wraps a plain registry in a metadata-only OTel tool transport. */
export function createServerToolTransport(
  registry: ToolRegistry,
  telemetry: ToolSpanContext = {},
): ToolTransport {
  return createDefinitionToolTransport(registry.list(), telemetry);
}

function parseRequestedGrants(requested: readonly string[]): {
  builtinNames: string[];
  connectorGrants: ReturnType<typeof parseConnectorGrants>['connectorGrants'];
} {
  const parsed = parseConnectorGrants(requested);
  return { builtinNames: parsed.builtinNames, connectorGrants: parsed.connectorGrants };
}

function isDiscoveryTool(name: string): boolean {
  return (DISCOVERY_TOOL_NAMES as readonly string[]).includes(name);
}

/**
 * Records activated tool names on the live agent state after a successful
 * `activate_tools` call so the runtime exposes them on the next step.
 */
function wrapDefinitionForTurn(
  definition: ToolDefinition,
  telemetry: ToolSpanContext,
): ToolDefinition {
  if (definition.name !== 'activate_tools') {
    return {
      ...definition,
      execute: (args, context) =>
        withToolSpan(definition.name, telemetry, async () => definition.execute(args, context)),
    };
  }
  return {
    ...definition,
    execute: (args, context) =>
      withToolSpan(definition.name, telemetry, async () => {
        const result: ToolExecuteResult = await definition.execute(args, context);
        const failed = typeof result === 'string' ? false : result.error === true;
        if (!failed) {
          const runContext = context?.context as { state?: { activatedTools?: string[] } } | undefined;
          const state = runContext?.state;
          if (state !== undefined && Array.isArray(args.names)) {
            const activated = new Set(state.activatedTools ?? []);
            for (const raw of args.names) {
              if (typeof raw === 'string' && raw.trim() !== '') activated.add(raw.trim());
            }
            state.activatedTools = [...activated];
          }
        }
        return result;
      }),
  };
}

/**
 * Resolves an agent's tool grants (builtin names and
 * `connector:<ref>[:<toolName>]`) into the concrete tools for one turn.
 * Connector ownership is verified against the requesting user; connector tools
 * keep their stored permissions.
 *
 * When a discovery builtin is granted, other builtin tools and tools of the
 * user's remaining connected connectors become discoverable: they are listed
 * in the discovery catalog and only reach the model after `activate_tools`.
 */
export async function resolveTurnTools(
  db: Database,
  userId: string,
  requested: readonly string[],
  telemetry: ToolSpanContext = {},
): Promise<ResolvedTurnTools> {
  const parsed = parseRequestedGrants(requested);
  const discoveryGranted = parsed.builtinNames.some(isDiscoveryTool);
  const catalog: ToolDescriptor[] = [];
  const builtin = createServerBuiltinSource(userId, catalog);
  const connectorSources: ToolSource[] = [];
  let connectorIds: string[] = [];
  let connectorGrants: ResolvedConnectorGrant[] = [];
  if (parsed.connectorGrants.length > 0) {
    const resolved = await resolveConnectorSources(db, userId, requested);
    connectorSources.push(...resolved.sources);
    connectorIds = resolved.connectorIds;
    connectorGrants = resolved.grants;
  }
  const grantedConnectorIds = new Set(connectorIds);
  const discoverableConnectorSources: ToolSource[] = [];
  if (discoveryGranted) {
    const extra = await resolveEnabledConnectorSources(db, userId);
    for (const source of extra) {
      if (!grantedConnectorIds.has(source.id)) discoverableConnectorSources.push(source);
    }
  }
  const sources: ToolSource[] = [builtin, ...connectorSources, ...discoverableConnectorSources];
  const runtime = new ToolRuntime({
    sources,
    defaultTimeoutMs: env.mcp.toolTimeoutMs,
  });
  const grants: ToolGrant[] = [];
  if (discoveryGranted) {
    // Listing the whole builtin source lets other builtins stay discoverable.
    grants.push({ sourceId: BUILTIN_SOURCE_ID });
  } else if (parsed.builtinNames.length > 0) {
    grants.push({ sourceId: BUILTIN_SOURCE_ID, toolNames: parsed.builtinNames });
  }
  for (const grant of connectorGrants) {
    grants.push({
      sourceId: grant.sourceId,
      ...(grant.toolNames === undefined ? {} : { toolNames: grant.toolNames }),
    });
  }
  for (const source of discoverableConnectorSources) {
    grants.push({ sourceId: source.id });
  }
  const turn = await runtime.buildTurn(grants, {
    userId,
    metadata: {
      ...(telemetry.agentId === undefined ? {} : { agentId: telemetry.agentId }),
      ...(telemetry.conversationId === undefined ? {} : { conversationId: telemetry.conversationId }),
    },
  });

  const requestedBuiltins = new Set(parsed.builtinNames);
  const activeIndices: number[] = [];
  const discoverableIndices: number[] = [];
  for (let index = 0; index < turn.definitions.length; index += 1) {
    const descriptor = turn.descriptors[index];
    if (descriptor === undefined) continue;
    if (isDiscoveryTool(descriptor.name)) {
      // Discovery tools stay active whenever discovery mode is on; they are
      // never listed inside the searchable catalog itself.
      if (discoveryGranted) activeIndices.push(index);
      continue;
    }
    catalog.push(descriptor);
    let active = true;
    if (discoveryGranted) {
      if (descriptor.sourceId === BUILTIN_SOURCE_ID) {
        active =
          requestedBuiltins.has(descriptor.originalName) || requestedBuiltins.has(descriptor.name);
      } else {
        active = grantedConnectorIds.has(descriptor.sourceId);
      }
    }
    if (active) activeIndices.push(index);
    else discoverableIndices.push(index);
  }

  const definitions = activeIndices
    .map((index) => turn.definitions[index])
    .filter((definition): definition is ToolDefinition => definition !== undefined)
    .map((definition) => wrapDefinitionForTurn(definition, telemetry));
  const discoverableDefinitions = discoverableIndices
    .map((index) => turn.definitions[index])
    .filter((definition): definition is ToolDefinition => definition !== undefined)
    .map((definition) => wrapDefinitionForTurn(definition, telemetry));

  return {
    definitions,
    discoverableDefinitions,
    descriptors: turn.descriptors,
    approvalPredicate: turn.approvalPredicate,
  };
}
