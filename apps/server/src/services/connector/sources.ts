import { logger } from '@mera/config';
import {
  findConnectorByIdOnly,
  listConnectorTools,
  listConnectorsByUser,
  type ConnectorRow,
  type ConnectorToolRow,
  type Database,
} from '@mera/db';
import {
  createDriveSource,
  createGmailSource,
  createGoogleCalendarSource,
  createJiraSource,
  GOOGLE_SERVICES,
  type GoogleService,
} from '@mera/connectors';
import { createMcpToolSource } from '@mera/mcp';
import {
  ToolSourceError,
  type ToolDescriptor,
  type ToolExecuteResult,
  type ToolSource,
  type ToolSourceContext,
} from '@mera/tools';
import { mcpManager, mcpSpecForConnector } from './mcpSpec';
import { ensureFreshToken } from './tokens';

export interface ConnectorSourceOptions {
  fetch?: typeof fetch;
}

function googleServices(row: ConnectorRow): GoogleService[] {
  const configured = row.config.services;
  if (!Array.isArray(configured)) return [...GOOGLE_SERVICES];
  const selected = configured.filter(
    (service): service is GoogleService =>
      typeof service === 'string' && (GOOGLE_SERVICES as readonly string[]).includes(service),
  );
  return selected.length === 0 ? [...GOOGLE_SERVICES] : selected;
}

function combineSources(id: string, kind: ToolSource['kind'], sources: ToolSource[]): ToolSource {
  const byName = new Map<string, { source: ToolSource; descriptor: ToolDescriptor }>();
  let descriptors: ToolDescriptor[] = [];

  async function listAll(ctx: ToolSourceContext): Promise<ToolDescriptor[]> {
    descriptors = [];
    byName.clear();
    for (const source of sources) {
      const listed = await source.listTools(ctx);
      for (const descriptor of listed) {
        descriptors.push(descriptor);
        byName.set(descriptor.name, { source, descriptor });
      }
    }
    return descriptors;
  }

  return {
    kind,
    id,
    async listTools(ctx) {
      const listed = await listAll(ctx);
      return listed.map((descriptor) => ({
        ...descriptor,
        metadata: descriptor.metadata === undefined ? undefined : { ...descriptor.metadata },
      }));
    },
    async execute(descriptor, args, ctx): Promise<ToolExecuteResult> {
      let match = byName.get(descriptor.name);
      if (match === undefined) {
        await listAll(ctx);
        match = byName.get(descriptor.name);
      }
      if (match === undefined) {
        throw new ToolSourceError('not_found', `Unknown connector tool: ${descriptor.name}`, {
          retryable: false,
        });
      }
      return match.source.execute(match.descriptor, args, ctx);
    },
  };
}

/**
 * Builds a concrete native ToolSource for one connector row. Token refresh is
 * resolved lazily per call so an expired access token never reaches a tool.
 */
export function createNativeSource(
  db: Database,
  row: ConnectorRow,
  options: ConnectorSourceOptions = {},
): ToolSource {
  const getAccessToken = async (): Promise<string> => {
    const latest = await findConnectorByIdOnly(db, row.id);
    if (latest === null || latest.status === 'disconnected') {
      throw new ToolSourceError(
        'authorization',
        'Connector is not connected. Reconnect it in Settings.',
        { retryable: false },
      );
    }
    return ensureFreshToken(
      db,
      latest,
      options.fetch === undefined ? {} : { fetchImpl: options.fetch },
    );
  };

  if (row.kind === 'native' && row.identifier === 'google-workspace') {
    const services = new Set(googleServices(row));
    const sources: ToolSource[] = [];
    const common = {
      id: row.id,
      sourceId: row.identifier,
      getAccessToken,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    };
    if (services.has('calendar')) sources.push(createGoogleCalendarSource(common));
    if (services.has('gmail')) sources.push(createGmailSource(common));
    if (services.has('drive')) sources.push(createDriveSource(common));
    return combineSources(row.id, 'connector', sources);
  }

  if (row.kind === 'native' && row.identifier === 'jira') {
    const cloudId = typeof row.config.cloudId === 'string' ? row.config.cloudId : '';
    if (cloudId === '') {
      throw new ToolSourceError(
        'runtime_unavailable',
        'Jira connector is missing its cloud id. Reconnect the connector.',
        { retryable: false },
      );
    }
    return createJiraSource({
      id: row.id,
      sourceId: row.identifier,
      getAccessToken,
      cloudId,
      ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
    });
  }

  throw new ToolSourceError(
    'runtime_unavailable',
    'This connector has no native tool adapter.',
    { retryable: false },
  );
}

/** Rewrites manifest descriptors with the permissions the user stored. */
function withStoredPermissions(source: ToolSource, rows: ConnectorToolRow[]): ToolSource {
  const byToolName = new Map(rows.map((row) => [row.toolName, row]));
  return {
    kind: source.kind,
    id: source.id,
    async listTools(ctx) {
      const listed = await source.listTools(ctx);
      const result: ToolDescriptor[] = [];
      for (const descriptor of listed) {
        const stored = byToolName.get(descriptor.originalName);
        if (stored === undefined) continue;
        const metadata = { ...(descriptor.metadata ?? {}), ...(stored.metadata ?? {}) };
        result.push({
          ...descriptor,
          displayName: stored.displayName ?? descriptor.displayName,
          description: stored.description,
          parameters:
            stored.inputSchema !== null &&
            typeof stored.inputSchema === 'object' &&
            !Array.isArray(stored.inputSchema)
              ? (stored.inputSchema as Record<string, unknown>)
              : descriptor.parameters,
          permission: stored.permission,
          metadata,
        });
      }
      return result;
    },
    async execute(descriptor, args, ctx) {
      const stored = byToolName.get(descriptor.originalName);
      if (stored === undefined || stored.permission === 'disabled') {
        throw new ToolSourceError('disabled', `Tool "${descriptor.name}" is disabled.`, {
          retryable: false,
        });
      }
      return source.execute(descriptor, args, ctx);
    },
  };
}

function createMcpSourceForRow(
  db: Database,
  row: ConnectorRow,
  options: ConnectorSourceOptions = {},
): ToolSource {
  return createMcpToolSource({
    id: row.id,
    sourceId: row.identifier,
    owner: row.userId,
    spec: () => mcpSpecForConnector(db, row, options),
    manager: mcpManager,
  });
}

/** Raw (unfiltered) descriptors straight from the adapter or MCP server. */
export async function listRawDescriptors(
  db: Database,
  row: ConnectorRow,
  options: ConnectorSourceOptions = {},
): Promise<ToolDescriptor[]> {
  const source =
    row.kind === 'native' ? createNativeSource(db, row, options) : createMcpSourceForRow(db, row, options);
  return source.listTools({ userId: row.userId });
}

/** Builds the policy-aware ToolSource exposed to the runtime for one connector. */
export async function createConnectorSourceForRow(
  db: Database,
  row: ConnectorRow,
  options: ConnectorSourceOptions = {},
): Promise<ToolSource> {
  const raw =
    row.kind === 'native'
      ? createNativeSource(db, row, options)
      : createMcpSourceForRow(db, row, options);
  const rows = await listConnectorTools(db, row.id);
  return withStoredPermissions(raw, rows);
}

export interface ConnectorGrantRef {
  /** Connector row id, identifier, or catalog id. */
  ref: string;
  /** Present for `connector:<ref>:<toolName>` single-tool grants. */
  toolName?: string;
}

export interface ParsedConnectorGrants {
  builtinNames: string[];
  connectorGrants: ConnectorGrantRef[];
}

/** Splits agent plugins into builtin names and `connector:<ref>[:<toolName>]` entries. */
export function parseConnectorGrants(plugins: readonly string[]): ParsedConnectorGrants {
  const builtinNames: string[] = [];
  const connectorGrants: ConnectorGrantRef[] = [];
  const seen = new Set<string>();
  for (const plugin of plugins) {
    if (plugin.startsWith('connector:')) {
      const rest = plugin.slice('connector:'.length).trim();
      if (rest === '') continue;
      let ref = rest;
      let toolName: string | undefined;
      const separator = rest.lastIndexOf(':');
      if (separator > 0) {
        const candidateTool = rest.slice(separator + 1).trim();
        const candidateRef = rest.slice(0, separator).trim();
        if (candidateRef !== '' && candidateTool !== '') {
          ref = candidateRef;
          toolName = candidateTool;
        }
      }
      const key = `${ref}:${toolName ?? '*'}`;
      if (seen.has(key)) continue;
      seen.add(key);
      connectorGrants.push(toolName === undefined ? { ref } : { ref, toolName });
    } else if (plugin.trim() !== '' && !builtinNames.includes(plugin)) {
      builtinNames.push(plugin);
    }
  }
  return { builtinNames, connectorGrants };
}

export interface ResolvedConnectorGrant {
  sourceId: string;
  /** Undefined means every enabled tool of the connector source. */
  toolNames?: string[];
}

export interface ResolvedConnectorSources {
  builtinNames: string[];
  sources: ToolSource[];
  connectorIds: string[];
  grants: ResolvedConnectorGrant[];
}

/**
 * Resolves every enabled, connected connector of a user; used to build the
 * discovery catalog when progressive-disclosure tools are granted.
 */
export async function resolveEnabledConnectorSources(
  db: Database,
  userId: string,
  options: ConnectorSourceOptions = {},
): Promise<ToolSource[]> {
  const owned = await listConnectorsByUser(db, userId);
  const sources: ToolSource[] = [];
  for (const row of owned) {
    if (!row.enabled || row.status !== 'connected') continue;
    try {
      sources.push(await createConnectorSourceForRow(db, row, options));
    } catch (error) {
      logger.warn(
        { connectorId: row.id, err: error instanceof Error ? error.message : 'unknown' },
        'skipping connector source that failed to initialize',
      );
    }
  }
  return sources;
}

/**
 * Resolves `connector:<ref>` / `connector:<ref>:<toolName>` grants against the
 * caller's own connectors. `ref` matches a connector row id, identifier or
 * catalog id. Unowned, disabled, disconnected or not-fully-connected connectors
 * are skipped.
 */
export async function resolveConnectorSources(
  db: Database,
  userId: string,
  plugins: readonly string[],
  options: ConnectorSourceOptions = {},
): Promise<ResolvedConnectorSources> {
  const parsed = parseConnectorGrants(plugins);
  if (parsed.connectorGrants.length === 0) {
    return { builtinNames: parsed.builtinNames, sources: [], connectorIds: [], grants: [] };
  }
  const owned = await listConnectorsByUser(db, userId);
  const ownedByRef = new Map<string, ConnectorRow>();
  for (const connector of owned) {
    ownedByRef.set(connector.id, connector);
    ownedByRef.set(connector.identifier, connector);
    if (connector.catalogId !== null && connector.catalogId !== '') {
      ownedByRef.set(connector.catalogId, connector);
    }
  }
  const groups = new Map<
    string,
    { row: ConnectorRow; allTools: boolean; toolNames: Set<string> }
  >();
  for (const grant of parsed.connectorGrants) {
    const row = ownedByRef.get(grant.ref);
    if (row === undefined || !row.enabled || row.status !== 'connected') continue;
    let group = groups.get(row.id);
    if (group === undefined) {
      group = { row, allTools: false, toolNames: new Set() };
      groups.set(row.id, group);
    }
    if (grant.toolName === undefined) group.allTools = true;
    else group.toolNames.add(grant.toolName);
  }
  const sources: ToolSource[] = [];
  const connectorIds: string[] = [];
  const grants: ResolvedConnectorGrant[] = [];
  for (const [connectorId, group] of groups) {
    try {
      const source = await createConnectorSourceForRow(db, group.row, options);
      sources.push(source);
      connectorIds.push(connectorId);
      grants.push(
        group.allTools
          ? { sourceId: source.id }
          : { sourceId: source.id, toolNames: [...group.toolNames] },
      );
    } catch (error) {
      logger.warn(
        { connectorId, err: error instanceof Error ? error.message : 'unknown' },
        'skipping connector source that failed to initialize',
      );
    }
  }
  return { builtinNames: parsed.builtinNames, sources, connectorIds, grants };
}
