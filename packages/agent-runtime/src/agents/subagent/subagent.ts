import type { SubAgentTransport } from '../../core/ports';
import type { ToolDefinition } from '../../core/tools';

export interface SubAgentChoice {
  id: string;
  name?: string;
  description?: string;
}

export interface SubAgentToolOptions {
  /** Tool name exposed to the model; defaults to `spawn_agent`. */
  name?: string;
  description?: string;
  /** Default child agent id; when agents are listed the model may override it via `agent`. */
  agentId?: string;
  /** Selectable child agents; when omitted the model cannot choose an agent. */
  agents?: readonly SubAgentChoice[];
  /** Maximum sub-agent nesting depth from the root agent; default 1. */
  maxDepth?: number;
}

const DEFAULT_TOOL_NAME = 'spawn_agent';
const DEFAULT_MAX_DEPTH = 1;

function defaultDescription(agents: readonly SubAgentChoice[]): string {
  if (agents.length === 0) {
    return 'Delegate a self-contained task to a subagent and return its final answer.';
  }
  const roster = agents
    .map((agent) => {
      const label = agent.name === undefined ? agent.id : `${agent.id} (${agent.name})`;
      return agent.description === undefined ? label : `${label}: ${agent.description}`;
    })
    .join('; ');
  return `Delegate a self-contained task to one of these subagents and return its final answer: ${roster}.`;
}

/**
 * Exposes a host `SubAgentTransport` as a normal tool. The child runs inside
 * the tool call through the regular tool-call task, and nesting beyond
 * `maxDepth` is rejected before the transport is called.
 */
export function createSubAgentTool(
  transport: SubAgentTransport,
  options: SubAgentToolOptions = {},
): ToolDefinition {
  const agents = options.agents ?? [];
  const agentIds = new Set(agents.map((agent) => agent.id));
  if (agentIds.size !== agents.length) {
    throw new Error('Sub-agent choices must have unique ids');
  }
  if (agents.length > 0 && options.agentId !== undefined && !agentIds.has(options.agentId)) {
    throw new Error(`Unknown default sub-agent "${options.agentId}"`);
  }

  const maxDepth = Math.max(0, options.maxDepth ?? DEFAULT_MAX_DEPTH);
  const requiresAgentArg = agents.length > 0 && options.agentId === undefined;
  const properties: Record<string, unknown> = {
    task: {
      type: 'string',
      description: 'Self-contained task or question for the subagent.',
    },
    context: {
      type: 'string',
      description: 'Optional background or constraints the subagent needs.',
    },
  };
  if (agents.length > 0) {
    properties.agent = {
      type: 'string',
      enum: agents.map((agent) => agent.id),
      description: 'Which subagent should handle the task.',
    };
  }

  return {
    name: options.name ?? DEFAULT_TOOL_NAME,
    description: options.description ?? defaultDescription(agents),
    parameters: {
      type: 'object',
      properties,
      required: requiresAgentArg ? ['agent', 'task'] : ['task'],
      additionalProperties: false,
    },
    execute: async (args, executeContext) => {
      if (executeContext === undefined) {
        throw new Error('Sub-agent tool requires a tool run context');
      }
      const task = typeof args.task === 'string' ? args.task.trim() : '';
      if (task === '') throw new Error('Sub-agent task is required');

      const runContext = executeContext.context as Parameters<SubAgentTransport['execSubAgent']>[1];
      const depth = (runContext.state.origin.depth ?? 0) + 1;
      if (depth > maxDepth) {
        throw new Error(`Nested sub-agents are not allowed (max depth ${maxDepth})`);
      }

      const requestedAgent = typeof args.agent === 'string' ? args.agent : undefined;
      const agentId = requestedAgent ?? options.agentId;
      if (agents.length > 0 && agentId !== undefined && !agentIds.has(agentId)) {
        throw new Error(`Unknown sub-agent "${agentId}"`);
      }
      if (requiresAgentArg && agentId === undefined) {
        throw new Error('Sub-agent id is required');
      }
      const context = typeof args.context === 'string' ? args.context.trim() : '';
      const origin = runContext.state.origin;

      const result = await transport.execSubAgent(
        {
          task,
          ...(agentId === undefined ? {} : { agentId }),
          ...(context === '' ? {} : { context }),
          depth,
          parent: {
            operationId: runContext.operationId,
            ...(runContext.conversationId === undefined
              ? {}
              : { conversationId: runContext.conversationId }),
            ...(origin.agentId === undefined ? {} : { agentId: origin.agentId }),
            ...(origin.agentName === undefined ? {} : { agentName: origin.agentName }),
            toolCallId: executeContext.call.id,
          },
        },
        runContext,
      );
      return result.content;
    },
  };
}
