import { buildWireName } from '@mera/tools';
import type {
  ToolCategory,
  ToolDescriptor,
  ToolExecuteResult,
  ToolSource,
  ToolSourceContext,
} from '@mera/tools';
import type { McpClientManager } from './manager';
import type { McpConnectionSpec, McpServerTool } from './types';

export interface McpToolSourceOptions {
  /** ToolSource.id: matches the connector row id used in agent grants. */
  id: string;
  /** Wire-name source segment, e.g. the connector identifier. */
  sourceId: string;
  /** Cache owner (the user id). */
  owner: string;
  /** Static spec or a provider resolved on every call (e.g. refreshed headers). */
  spec: McpConnectionSpec | (() => Promise<McpConnectionSpec>);
  manager: McpClientManager;
}

function categoryFor(tool: McpServerTool): ToolCategory {
  if (tool.annotations?.readOnlyHint === true) return 'read';
  if (tool.annotations?.destructiveHint === true) return 'delete';
  return 'write';
}

function toDescriptor(tool: McpServerTool, sourceId: string, source: ToolSource['kind']): ToolDescriptor {
  const category = categoryFor(tool);
  return {
    name: buildWireName(sourceId, tool.name),
    ...(tool.title === undefined ? {} : { displayName: tool.title }),
    description: tool.description,
    parameters: tool.inputSchema,
    source,
    sourceId,
    originalName: tool.name,
    permission: category === 'read' ? 'auto' : 'needs_approval',
    metadata: {
      category,
      ...(tool.annotations === undefined ? {} : { annotations: tool.annotations }),
      ...(tool.outputSchema === undefined ? {} : { outputSchema: tool.outputSchema }),
    },
  };
}

/** Wraps an MCP server connection as a ToolSource for the tool runtime gateway. */
export function createMcpToolSource(options: McpToolSourceOptions): ToolSource {
  const resolveSpec = async (): Promise<McpConnectionSpec> =>
    typeof options.spec === 'function' ? options.spec() : options.spec;

  return {
    kind: 'mcp',
    id: options.id,
    async listTools(_ctx: ToolSourceContext): Promise<ToolDescriptor[]> {
      const spec = await resolveSpec();
      const tools = await options.manager.listTools(spec, options.owner);
      return tools.map((tool) => toDescriptor(tool, options.sourceId, 'mcp'));
    },
    async execute(
      descriptor: ToolDescriptor,
      args: Record<string, unknown>,
      ctx: ToolSourceContext,
    ): Promise<ToolExecuteResult> {
      const spec = await resolveSpec();
      const result = await options.manager.callTool(
        spec,
        options.owner,
        descriptor.originalName,
        args,
        ctx.signal === undefined ? {} : { signal: ctx.signal },
      );
      return {
        output: result.output,
        error: result.error,
        status: 'completed',
        ...(result.artifacts === undefined ? {} : { artifacts: result.artifacts }),
      };
    },
  };
}
