import { PrimaryAgent } from '../primaryAgent';
import type { PrimaryAgentOptions } from '../primaryAgent';
import type { Agent, AgentDecisionInput, AgentModelConfig } from '../../core/agent';
import type { LLMToolDefinition } from '../../core/llm';
import { getToolCalls } from '../../core/messages';
import type { AgentRuntimeHost } from '../../core/ports';
import type { AgentState } from '../../core/state';
import { cloneAgentState } from '../../core/state';
import type { TokenUsage } from '../../core/usage';
import { AgentRuntime } from '../../core/runtime';
import type { AgentRuntimeConfig } from '../../core/runtime';
import { createRuntimeContext } from '../../core/context';
import type { AgentEvent } from '../../core/event';
import type { AgentLoopResult, AgentStopReason } from '../../loop';
import type { AgentTask, ToolExecutionMode } from '../../task';
import { applySystemPrompt, resolveSystemPrompt } from './prompt';
import type { RenderSystemPrompt } from './prompt';

export interface HandoffAgentConfig {
  id: string;
  name?: string;
  description?: string;
  instructions?: string | null;
  tools?: readonly LLMToolDefinition[];
  modelConfig?: AgentModelConfig;
  calculateCost?: (usage: TokenUsage, modelConfig?: AgentModelConfig) => number | undefined;
  maxToolCalls?: number;
  maxRepeatedToolCalls?: number;
  maxSteps?: number;
  requireApprovalFor?: PrimaryAgentOptions['requireApprovalFor'];
  toolExecution?: ToolExecutionMode;
}

export interface HandoffTransition {
  from?: string;
  to: string;
  reason?: string;
}

export interface HandoffRuntimeOptions {
  host: AgentRuntimeHost;
  agents: readonly HandoffAgentConfig[];
  startAgentId?: string;
  /** Maximum transfers before handoff tools are withheld; defaults to 10. */
  maxHandoffs?: number;
  /** Total step budget across the handoff chain; defaults to 25. */
  maxSteps?: number;
  knowledgeContext?: string;
  memoryContext?: string;
  renderSystemPrompt?: RenderSystemPrompt;
  hostForAgent?: (agent: HandoffAgentConfig) => AgentRuntimeHost;
  runtime?: Omit<AgentRuntimeConfig, 'maxSteps'>;
}

export interface HandoffResult extends AgentLoopResult {
  finalAgentId: string;
  handoffs: HandoffTransition[];
}

const DEFAULT_MAX_HANDOFFS = 10;
const DEFAULT_MAX_STEPS = 25;
const HANDOFF_PREFIX = 'transfer_to_';

function safeToolSuffix(agentId: string): string {
  return agentId.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function handoffToolName(agentId: string): string {
  return `${HANDOFF_PREFIX}${safeToolSuffix(agentId)}`;
}

function handoffToolDefinition(target: HandoffAgentConfig, toolName: string): LLMToolDefinition {
  const label = target.name === undefined ? target.id : `${target.name} (${target.id})`;
  const description =
    target.description === undefined || target.description.trim() === ''
      ? `Transfer the conversation to ${label}.`
      : `Transfer the conversation to ${label}: ${target.description}`;
  return {
    name: toolName,
    description: `${description} Provide a short reason for the handoff.`,
    parameters: {
      type: 'object',
      properties: {
        reason: {
          type: 'string',
          description: 'Why this agent should take over the conversation.',
        },
      },
      additionalProperties: false,
    },
  };
}

class HandoffAgent implements Agent {
  readonly name: string;
  readonly tools: readonly LLMToolDefinition[];
  readonly modelConfig?: AgentModelConfig;
  readonly calculateCost?: (
    usage: TokenUsage,
    modelConfig?: AgentModelConfig,
  ) => number | undefined;

  private readonly inner: PrimaryAgent;
  private readonly targets: ReadonlyMap<string, string>;

  constructor(
    config: HandoffAgentConfig,
    tools: readonly LLMToolDefinition[],
    targets: ReadonlyMap<string, string>,
  ) {
    this.name = config.name ?? config.id;
    this.tools = tools;
    this.modelConfig = config.modelConfig;
    this.calculateCost = config.calculateCost;
    this.targets = targets;
    this.inner = new PrimaryAgent({
      tools,
      ...(config.modelConfig === undefined ? {} : { modelConfig: config.modelConfig }),
      ...(config.calculateCost === undefined ? {} : { calculateCost: config.calculateCost }),
      ...(config.maxToolCalls === undefined ? {} : { maxToolCalls: config.maxToolCalls }),
      ...(config.maxRepeatedToolCalls === undefined
        ? {}
        : { maxRepeatedToolCalls: config.maxRepeatedToolCalls }),
      ...(config.requireApprovalFor === undefined
        ? {}
        : { requireApprovalFor: config.requireApprovalFor }),
      ...(config.toolExecution === undefined ? {} : { toolExecution: config.toolExecution }),
    });
  }

  next(input: AgentDecisionInput): AgentTask {
    const { previous } = input;
    if (previous?.type === 'model_call') {
      const calls = getToolCalls(previous.message);
      const handoffCall = calls.find((call) => this.targets.has(call.name));
      if (handoffCall !== undefined) {
        const to = this.targets.get(handoffCall.name);
        if (to !== undefined) {
          const rawReason = handoffCall.args.reason;
          const reason = typeof rawReason === 'string' ? rawReason.trim() : '';
          return {
            type: 'handoff',
            to,
            calls,
            callId: handoffCall.id,
            ...(reason === '' ? {} : { reason }),
          };
        }
      }
    }
    return this.inner.next(input);
  }
}

function requireAgent(
  agents: ReadonlyMap<string, HandoffAgentConfig>,
  agentId: string,
): HandoffAgentConfig {
  const agent = agents.get(agentId);
  if (agent === undefined) {
    throw new Error(`Unknown handoff agent "${agentId}"`);
  }
  return agent;
}

/**
 * Sequential multi-agent mode: one active agent at a time owns the shared
 * conversation. A model hands off by calling a generated `transfer_to_<id>`
 * tool; the runtime parks the current agent, applies the target agent's prompt
 * and continues from the same transcript, usage and step count.
 */
export class HandoffRuntime {
  private readonly options: HandoffRuntimeOptions;
  private readonly agents: Map<string, HandoffAgentConfig>;
  private readonly startAgentId: string;
  private readonly toolNames: Map<string, string>;

  constructor(options: HandoffRuntimeOptions) {
    if (options.agents.length === 0) throw new Error('HandoffRuntime requires at least one agent');
    this.options = options;
    this.agents = new Map();
    for (const agent of options.agents) {
      if (this.agents.has(agent.id)) {
        throw new Error(`Duplicate handoff agent id "${agent.id}"`);
      }
      this.agents.set(agent.id, agent);
    }
    const startAgentId = options.startAgentId ?? options.agents[0]?.id;
    if (startAgentId === undefined) throw new Error('HandoffRuntime requires a start agent');
    requireAgent(this.agents, startAgentId);
    this.startAgentId = startAgentId;

    this.toolNames = new Map();
    const seen = new Map<string, string>();
    for (const agent of options.agents) {
      const toolName = handoffToolName(agent.id);
      const previous = seen.get(toolName);
      if (previous !== undefined) {
        throw new Error(
          `Handoff tool name collision between "${previous}" and "${agent.id}" ("${toolName}")`,
        );
      }
      seen.set(toolName, agent.id);
      this.toolNames.set(agent.id, toolName);
    }
    for (const agent of options.agents) {
      const agentTools = new Set((agent.tools ?? []).map((tool) => tool.name));
      for (const peer of options.agents) {
        if (peer.id === agent.id) continue;
        const toolName = this.toolNames.get(peer.id);
        if (toolName !== undefined && agentTools.has(toolName)) {
          throw new Error(
            `Agent "${agent.id}" already defines tool "${toolName}", which is reserved for handoff to "${peer.id}"`,
          );
        }
      }
    }
  }

  private prepareAgent(
    state: AgentState,
    agent: HandoffAgentConfig,
    canHandoff: boolean,
  ): { agent: HandoffAgent; state: AgentState } {
    const handoffTools: LLMToolDefinition[] = [];
    const targets = new Map<string, string>();
    if (canHandoff) {
      for (const peer of this.agents.values()) {
        if (peer.id === agent.id) continue;
        const toolName = this.toolNames.get(peer.id);
        if (toolName === undefined) continue;
        handoffTools.push(handoffToolDefinition(peer, toolName));
        targets.set(toolName, peer.id);
      }
    }
    const tools: LLMToolDefinition[] = [...(agent.tools ?? []), ...handoffTools];
    const prompt = resolveSystemPrompt(
      agent,
      tools,
      this.options.knowledgeContext,
      this.options.memoryContext,
      this.options.renderSystemPrompt,
    );
    const origin = {
      ...state.origin,
      agentId: agent.id,
      agentName: agent.name ?? agent.id,
    };
    const preparedState = applySystemPrompt(state, prompt);
    return {
      agent: new HandoffAgent(agent, tools, targets),
      state: { ...preparedState, origin },
    };
  }

  /**
   * Runs the handoff chain until the active agent finishes, errors,
   * interrupts, parks for human input or hits the step budget.
   */
  async run(initialState: AgentState, context = createRuntimeContext()): Promise<HandoffResult> {
    const maxHandoffs = Math.max(0, this.options.maxHandoffs ?? DEFAULT_MAX_HANDOFFS);
    const maxSteps = this.options.maxSteps ?? DEFAULT_MAX_STEPS;
    const runtimeOptions = this.options.runtime ?? {};
    const handoffs: HandoffTransition[] = [];
    const events: AgentEvent[] = [];
    let llmAttemptCount = 0;
    let state = cloneAgentState(initialState);
    let agentId = this.startAgentId;
    let stopReason: AgentStopReason = 'no_next_context';
    let error: unknown;

    for (;;) {
      const config = requireAgent(this.agents, agentId);
      const prepared = this.prepareAgent(state, config, handoffs.length < maxHandoffs);
      state = prepared.state;
      const host = this.options.hostForAgent?.(config) ?? this.options.host;
      const agentLimit =
        config.maxSteps === undefined ? undefined : state.stepCount + Math.max(0, config.maxSteps);
      const absoluteLimit = agentLimit === undefined ? maxSteps : Math.min(maxSteps, agentLimit);
      const runtime = new AgentRuntime(prepared.agent, host, {
        ...runtimeOptions,
        maxSteps: absoluteLimit,
      });
      const result = await runtime.run(
        state,
        createRuntimeContext({
          startedAt: context.startedAt,
          ...(context.signal === undefined ? {} : { signal: context.signal }),
          ...(context.timeLimitMs === undefined ? {} : { timeLimitMs: context.timeLimitMs }),
          maxSteps: absoluteLimit,
        }),
      );
      events.push(...result.events);
      llmAttemptCount += result.llmAttemptCount;
      state = result.state;

      if (result.stopReason === 'handoff') {
        const request = state.pendingHandoff;
        if (request === undefined) {
          stopReason = 'error';
          error = new Error('Handoff state is missing the pending handoff request');
          break;
        }
        if (!this.agents.has(request.to)) {
          stopReason = 'error';
          error = new Error(`Unknown handoff target "${request.to}"`);
          break;
        }
        const { pendingHandoff: _pending, ...rest } = state;
        state = { ...rest, status: 'running' };
        handoffs.push({
          ...(request.from === undefined ? {} : { from: request.from }),
          to: request.to,
          ...(request.reason === undefined ? {} : { reason: request.reason }),
        });
        agentId = request.to;
        continue;
      }

      stopReason = result.stopReason;
      if (result.error !== undefined) error = result.error;
      break;
    }

    return {
      state,
      stopReason,
      steps: state.stepCount,
      events,
      llmAttemptCount,
      finalAgentId: agentId,
      handoffs,
      ...(error === undefined ? {} : { error }),
    };
  }
}
