import type { Agent, AgentDecisionInput, AgentModelConfig } from '../../core/agent';
import { createRuntimeContext } from '../../core/context';
import type { LLMToolDefinition } from '../../core/llm';
import { getToolCalls } from '../../core/messages';
import type { AgentRuntimeHost } from '../../core/ports';
import type { AgentState } from '../../core/state';
import { createAgentState } from '../../core/state';
import { AgentRuntime } from '../../core/runtime';
import type { AgentTask } from '../../task';
import type {
  OrchestratorAgentConfig,
  OrchestratorInstruction,
  OrchestratorResult,
  OrchestratorSupervisor,
  OrchestratorTaskSpec,
  SupervisorDecisionInput,
} from './orchestrator';

export const ORCHESTRATOR_DECIDE_TOOL = 'orchestrator_decide';

export interface ToolSupervisorOptions {
  host: AgentRuntimeHost;
  agents: readonly OrchestratorAgentConfig[];
  instructions?: string;
  modelConfig?: AgentModelConfig;
}

const DECISIONS = [
  'speak',
  'broadcast',
  'delegate',
  'execute_task',
  'execute_tasks',
  'finish',
] as const;

type DecisionName = (typeof DECISIONS)[number];

function stringArg(args: Record<string, unknown>, key: string): string | undefined {
  const value = args[key];
  return typeof value === 'string' ? value : undefined;
}

function numberArg(args: Record<string, unknown>, key: string): number | undefined {
  const value = args[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function requireStringArg(args: Record<string, unknown>, key: string): string {
  const value = stringArg(args, key);
  if (value === undefined || value.trim() === '') {
    throw new Error(`orchestrator_decide requires "${key}"`);
  }
  return value;
}

function requireKnownAgent(agentIds: ReadonlySet<string>, agentId: string): string {
  if (!agentIds.has(agentId)) throw new Error(`Unknown orchestrator agent "${agentId}"`);
  return agentId;
}

function parseTask(value: unknown, agentIds: ReadonlySet<string>): OrchestratorTaskSpec {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('orchestrator_decide tasks must be objects');
  }
  const task = value as Record<string, unknown>;
  const agentId = requireKnownAgent(agentIds, requireStringArg(task, 'agentId'));
  const instruction = requireStringArg(task, 'instruction');
  const timeout = numberArg(task, 'timeout');
  const title = stringArg(task, 'title');
  return {
    agentId,
    instruction,
    ...(timeout === undefined ? {} : { timeout }),
    ...(title === undefined ? {} : { title }),
  };
}

export function parseOrchestratorDecision(
  args: Record<string, unknown>,
  agents: readonly { id: string }[],
): OrchestratorInstruction {
  const agentIds = new Set(agents.map((agent) => agent.id));
  const decision = stringArg(args, 'decision');
  if (decision === undefined || !DECISIONS.includes(decision as DecisionName)) {
    throw new Error(`Unknown orchestrator decision "${String(args.decision ?? '')}"`);
  }

  switch (decision as DecisionName) {
    case 'speak': {
      const agentId = requireKnownAgent(agentIds, requireStringArg(args, 'agentId'));
      const instruction = stringArg(args, 'instruction');
      return {
        type: 'call_agent',
        agentId,
        ...(instruction === undefined ? {} : { instruction }),
      };
    }
    case 'broadcast': {
      const raw = args.agentIds;
      if (!Array.isArray(raw) || raw.length === 0) {
        throw new Error('orchestrator_decide broadcast requires non-empty "agentIds"');
      }
      const ids: string[] = [];
      for (const value of raw) {
        if (typeof value !== 'string') {
          throw new Error('orchestrator_decide broadcast agentIds must be strings');
        }
        ids.push(requireKnownAgent(agentIds, value));
      }
      const instruction = stringArg(args, 'instruction');
      return {
        type: 'parallel_call_agents',
        agentIds: ids,
        ...(instruction === undefined ? {} : { instruction }),
        ...(args.disableTools === true ? { disableTools: true } : {}),
      };
    }
    case 'delegate': {
      const agentId = requireKnownAgent(agentIds, requireStringArg(args, 'agentId'));
      const reason = stringArg(args, 'reason');
      return {
        type: 'delegate',
        agentId,
        ...(reason === undefined ? {} : { reason }),
      };
    }
    case 'execute_task': {
      const agentId = requireKnownAgent(agentIds, requireStringArg(args, 'agentId'));
      const instruction = requireStringArg(args, 'instruction');
      const timeout = numberArg(args, 'timeout');
      const title = stringArg(args, 'title');
      return {
        type: 'exec_async_task',
        agentId,
        instruction,
        ...(timeout === undefined ? {} : { timeout }),
        ...(title === undefined ? {} : { title }),
      };
    }
    case 'execute_tasks': {
      const raw = args.tasks;
      if (!Array.isArray(raw) || raw.length === 0) {
        throw new Error('orchestrator_decide execute_tasks requires non-empty "tasks"');
      }
      return {
        type: 'batch_exec_async_tasks',
        tasks: raw.map((task) => parseTask(task, agentIds)),
      };
    }
    case 'finish': {
      const reason = stringArg(args, 'reason') ?? 'supervisor_finished';
      const content = stringArg(args, 'content');
      return {
        type: 'finish',
        reason,
        ...(content === undefined ? {} : { content }),
      };
    }
  }
}

function decisionToolDefinition(agents: readonly OrchestratorAgentConfig[]): LLMToolDefinition {
  const ids = agents.map((agent) => agent.id);
  return {
    name: ORCHESTRATOR_DECIDE_TOOL,
    description:
      'Choose the next action for the multi-agent group. Call exactly once per supervisor turn.',
    parameters: {
      type: 'object',
      properties: {
        decision: {
          type: 'string',
          enum: [...DECISIONS],
          description:
            'speak=one agent, broadcast=parallel agents, delegate=hand off and finish, execute_task=one async task, execute_tasks=parallel async tasks, finish=end with final answer.',
        },
        agentId: {
          type: 'string',
          enum: ids,
          description: 'Target agent for speak/delegate/execute_task.',
        },
        agentIds: {
          type: 'array',
          items: { type: 'string', enum: ids },
          description: 'Targets for broadcast.',
        },
        instruction: {
          type: 'string',
          description: 'Task or question for the target agent(s).',
        },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              agentId: { type: 'string', enum: ids },
              instruction: { type: 'string' },
              timeout: { type: 'number' },
              title: { type: 'string' },
            },
            required: ['agentId', 'instruction'],
            additionalProperties: false,
          },
          description: 'Parallel async tasks for execute_tasks.',
        },
        timeout: {
          type: 'number',
          description: 'Optional timeout in milliseconds for execute_task.',
        },
        title: { type: 'string', description: 'Optional short title for execute_task.' },
        reason: { type: 'string', description: 'Reason for delegate or finish.' },
        content: { type: 'string', description: 'Optional final answer for finish.' },
        disableTools: { type: 'boolean', description: 'Disable worker tools for broadcast.' },
      },
      required: ['decision'],
      additionalProperties: false,
    },
  };
}

function supervisorPrompt(
  agents: readonly OrchestratorAgentConfig[],
  instructions?: string,
): string {
  const roster = agents
    .map((agent) => {
      const name = agent.name === undefined ? agent.id : `${agent.name} (${agent.id})`;
      const description =
        agent.description === undefined || agent.description.trim() === ''
          ? 'No description.'
          : agent.description.trim();
      return `- ${name}: ${description}`;
    })
    .join('\n');
  const custom = (instructions ?? '').trim();
  return [
    custom,
    `You are the supervisor of a multi-agent group. Call the "${ORCHESTRATOR_DECIDE_TOOL}" tool exactly once to choose the next action. You may see the conversation and previous action metadata; do not answer the user directly unless you use decision "finish".`,
    `Available agents:\n${roster}`,
    'Decisions: speak (one agent responds), broadcast (multiple agents respond in parallel), delegate (hand the conversation to one agent and finish), execute_task (one async task), execute_tasks (parallel async tasks), finish (end orchestration with optional content).',
  ]
    .filter((part) => part !== '')
    .join('\n\n');
}

function describeResult(previous: OrchestratorResult | undefined): string {
  if (previous === undefined || previous.type === 'init') {
    return 'The orchestration has started. Choose the first action.';
  }
  switch (previous.type) {
    case 'agent_spoke':
      return `Previous result: agent "${previous.agentId}" spoke (${previous.success ? 'success' : `failed: ${previous.error ?? 'unknown error'}`}). Choose the next action.`;
    case 'agents_broadcasted': {
      const summary = previous.results
        .map(
          (result) =>
            `${result.agentId}:${result.success ? 'ok' : `failed(${result.error ?? 'unknown'})`}`,
        )
        .join(', ');
      return `Previous result: broadcast completed (${summary}). Choose the next action.`;
    }
    case 'task_completed':
      return `Previous result: async task for "${previous.agentId}" ${previous.success ? 'completed' : `failed: ${previous.error ?? 'unknown error'}`}. Choose the next action.`;
    case 'tasks_completed': {
      const summary = previous.results
        .map(
          (result) =>
            `${result.agentId}:${result.success ? 'ok' : `failed(${result.error ?? 'unknown'})`}`,
        )
        .join(', ');
      return `Previous result: async tasks completed (${summary}). Choose the next action.`;
    }
    case 'delegated':
      return `Previous result: delegated to "${previous.agentId}".`;
  }
}

class SupervisorDecisionAgent implements Agent {
  readonly tools: readonly LLMToolDefinition[];
  readonly modelConfig?: AgentModelConfig;
  decision?: OrchestratorInstruction;

  private readonly agents: readonly { id: string }[];

  constructor(
    agents: readonly { id: string }[],
    tool: LLMToolDefinition,
    modelConfig?: AgentModelConfig,
  ) {
    this.agents = agents;
    this.tools = [tool];
    this.modelConfig = modelConfig;
  }

  next(input: AgentDecisionInput): AgentTask {
    const { state, previous } = input;
    if (state.status !== 'running') {
      return { type: 'finish', reason: `status:${state.status}` };
    }
    if (previous === undefined) return { type: 'handle_model_call' };
    if (previous.type === 'model_call') {
      const call = getToolCalls(previous.message).find(
        (candidate) => candidate.name === ORCHESTRATOR_DECIDE_TOOL,
      );
      if (call === undefined) return { type: 'finish', reason: 'no_decision' };
      this.decision = parseOrchestratorDecision(call.args, this.agents);
      return { type: 'finish', reason: 'decision' };
    }
    if (previous.type === 'finish') {
      return {
        type: 'finish',
        content: previous.content,
        ...(previous.reason === undefined ? {} : { reason: previous.reason }),
      };
    }
    if (previous.type === 'interrupted') {
      return { type: 'finish', reason: previous.reason ?? 'interrupted' };
    }
    return { type: 'handle_model_call' };
  }
}

function supervisorState(
  options: ToolSupervisorOptions,
  state: AgentState,
  previous: OrchestratorResult | undefined,
): AgentState {
  const system = supervisorPrompt(options.agents, options.instructions);
  const conversation = state.messages
    .filter((message) => message.role !== 'system')
    .map((message) => ({ ...message }));
  return createAgentState({
    origin: { ...state.origin },
    messages: [
      { role: 'system', content: system },
      ...conversation,
      { role: 'user', content: describeResult(previous) },
    ],
  });
}

/**
 * Default LLM-backed supervisor: runs a one-shot `AgentRuntime` turn whose
 * only decision is an `orchestrator_decide` tool call, then translates that
 * call into an `OrchestratorInstruction`. Its internal events are not
 * published to the group's stream to avoid a premature `done` frame.
 */
export function createToolSupervisor(options: ToolSupervisorOptions): OrchestratorSupervisor {
  if (options.agents.length === 0) {
    throw new Error('createToolSupervisor requires at least one agent');
  }
  const tool = decisionToolDefinition(options.agents);
  const host: AgentRuntimeHost = {
    operation: {
      operationId: options.host.operation.operationId,
      ...(options.host.operation.conversationId === undefined
        ? {}
        : { conversationId: options.host.operation.conversationId }),
    },
    transports: {
      llm: options.host.transports.llm,
    },
  };

  return {
    async decide(input: SupervisorDecisionInput): Promise<OrchestratorInstruction> {
      const agent = new SupervisorDecisionAgent(options.agents, tool, options.modelConfig);
      const runtime = new AgentRuntime(agent, host, { maxSteps: 2 });
      const result = await runtime.run(
        supervisorState(options, input.state, input.previous),
        createRuntimeContext({ maxSteps: 2 }),
      );
      if (result.stopReason === 'error' || result.error !== undefined) {
        throw result.error instanceof Error
          ? result.error
          : new Error(`Supervisor failed with stop reason "${result.stopReason}"`);
      }
      if (result.stopReason !== 'done' || agent.decision === undefined) {
        throw new Error(`Supervisor did not choose an action (stop reason: ${result.stopReason})`);
      }
      return agent.decision;
    },
  };
}
