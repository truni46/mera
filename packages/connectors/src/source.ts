import {
  buildWireName,
  defaultPermissionForCategory,
  ToolSourceError,
} from '@mera/tools';
import type {
  ToolCategory,
  ToolDescriptor,
  ToolExecuteResult,
  ToolSource,
  ToolSourceContext,
} from '@mera/tools';

/** Runtime services handed to a connector tool handler. */
export interface ConnectorToolRuntime {
  accessToken: string;
  fetchImpl: typeof fetch;
  signal?: AbortSignal;
}

export type ConnectorToolHandler = (
  args: Record<string, unknown>,
  runtime: ConnectorToolRuntime,
) => Promise<ToolExecuteResult> | ToolExecuteResult;

export interface ConnectorToolDefinition {
  /** Tool name without the source prefix, e.g. `calendar_list_events`. */
  name: string;
  displayName: string;
  description: string;
  category: ToolCategory;
  parameters: Record<string, unknown>;
  handler: ConnectorToolHandler;
}

export interface ConnectorSourceOptions {
  /** Connector row id exposed as ToolSource.id. */
  id: string;
  /** Wire-name source segment; defaults per connector (e.g. `google-workspace`). */
  sourceId: string;
  tools: readonly ConnectorToolDefinition[];
  getAccessToken: () => Promise<string>;
  fetch?: typeof fetch;
}

/**
 * Builds a ToolSource from native tool definitions. Handles descriptor
 * construction, wire-name resolution, token retrieval and error hygiene.
 */
export function createConnectorSource(options: ConnectorSourceOptions): ToolSource {
  const fetchImpl = options.fetch ?? fetch;
  const toolsByOriginalName = new Map<string, ConnectorToolDefinition>();
  const toolsByWireName = new Map<string, ConnectorToolDefinition>();
  const descriptors: ToolDescriptor[] = [];

  for (const tool of options.tools) {
    if (toolsByOriginalName.has(tool.name)) {
      throw new Error(`Duplicate connector tool: ${tool.name}`);
    }
    toolsByOriginalName.set(tool.name, tool);
    const wireName = buildWireName(options.sourceId, tool.name);
    toolsByWireName.set(wireName, tool);
    descriptors.push({
      name: wireName,
      displayName: tool.displayName,
      description: tool.description,
      parameters: tool.parameters,
      source: 'connector',
      sourceId: options.sourceId,
      originalName: tool.name,
      permission: defaultPermissionForCategory(tool.category),
      metadata: { category: tool.category },
    });
  }

  async function resolveAccessToken(): Promise<string> {
    let token: string;
    try {
      token = await options.getAccessToken();
    } catch (error) {
      if (error instanceof ToolSourceError) throw error;
      throw new ToolSourceError(
        'authorization',
        'Could not obtain an access token for the connector. Reconnect the connector.',
        { retryable: false },
      );
    }
    if (typeof token !== 'string' || token === '') {
      throw new ToolSourceError(
        'authorization',
        'The connector has no valid access token. Reconnect the connector.',
        { retryable: false },
      );
    }
    return token;
  }

  return {
    kind: 'connector',
    id: options.id,
    async listTools(_ctx: ToolSourceContext): Promise<ToolDescriptor[]> {
      return descriptors.map((descriptor) => ({
        ...descriptor,
        metadata: descriptor.metadata === undefined ? undefined : { ...descriptor.metadata },
      }));
    },
    async execute(
      descriptor: ToolDescriptor,
      args: Record<string, unknown>,
      ctx: ToolSourceContext,
    ): Promise<ToolExecuteResult> {
      const tool =
        toolsByWireName.get(descriptor.name) ??
        toolsByOriginalName.get(descriptor.originalName);
      if (tool === undefined) {
        throw new ToolSourceError(
          'validation',
          `Unknown connector tool: ${descriptor.originalName || descriptor.name}`,
          { retryable: false },
        );
      }
      const accessToken = await resolveAccessToken();
      return tool.handler(args, { accessToken, fetchImpl, signal: ctx.signal });
    },
  };
}
