import type { Agent, AgentDecisionInput, AgentModelConfig } from '../core/agent';
import type { LLMToolDefinition } from '../core/llm';
import { getToolCalls } from '../core/messages';
import type { BlockedToolCall, ToolCall } from '../core/message';
import type { AgentState } from '../core/state';
import type { TokenUsage } from '../core/usage';
import type { AgentTask, AgentTaskResult, HumanResponse, ToolExecutionMode } from '../task';

export interface PrimaryAgentOptions {
  tools?: readonly LLMToolDefinition[];
  /** Hidden tools that become callable once listed in `state.activatedTools`. */
  discoverableTools?: readonly LLMToolDefinition[];
  modelConfig?: AgentModelConfig;
  /** Tools that need explicit human approval before execution. */
  requireApprovalFor?: readonly string[] | ((call: ToolCall) => boolean);
  /** Maximum tool calls executed across the turn. */
  maxToolCalls?: number;
  /** Blocks the same name+args call after this many attempts. */
  maxRepeatedToolCalls?: number;
  /** How a batch of tool calls is scheduled; defaults to parallel. */
  toolExecution?: ToolExecutionMode;
  calculateCost?: (usage: TokenUsage, modelConfig?: AgentModelConfig) => number | undefined;
}

const DEFAULT_MAX_REPEATED_TOOL_CALLS = 3;

function isEmptyArgs(args: Record<string, unknown>): boolean {
  return Object.keys(args).length === 0;
}

function requiresArgs(parameters: Record<string, unknown>): boolean {
  const required = parameters.required;
  return Array.isArray(required) && required.length > 0;
}

function callSignature(call: ToolCall): string {
  return `${call.name}:${JSON.stringify(call.args)}`;
}

/**
 * Default brain: a stateless ReAct policy. It decides one task from the state
 * and the previous result; the runtime executes it and the host owns all IO.
 */
export class PrimaryAgent implements Agent {
  readonly name = 'PrimaryAgent';
  readonly tools: readonly LLMToolDefinition[];
  readonly modelConfig?: AgentModelConfig;
  readonly calculateCost?: (
    usage: TokenUsage,
    modelConfig?: AgentModelConfig,
  ) => number | undefined;

  private readonly discoverableByName: Map<string, LLMToolDefinition>;
  private readonly requireApprovalFor?: readonly string[] | ((call: ToolCall) => boolean);
  private readonly maxToolCalls?: number;
  private readonly maxRepeatedToolCalls: number;
  private readonly toolExecution: ToolExecutionMode;

  constructor(options: PrimaryAgentOptions = {}) {
    this.tools = (options.tools ?? []).map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    }));
    const staticNames = new Set(this.tools.map((tool) => tool.name));
    this.discoverableByName = new Map(
      (options.discoverableTools ?? [])
        .filter((tool) => !staticNames.has(tool.name))
        .map((tool) => [tool.name, { ...tool }]),
    );
    this.modelConfig = options.modelConfig;
    this.calculateCost = options.calculateCost;
    this.requireApprovalFor = options.requireApprovalFor;
    this.maxToolCalls = options.maxToolCalls;
    this.maxRepeatedToolCalls = options.maxRepeatedToolCalls ?? DEFAULT_MAX_REPEATED_TOOL_CALLS;
    this.toolExecution = options.toolExecution ?? 'parallel';
  }

  toolsFor(state: AgentState): readonly LLMToolDefinition[] {
    const activated = state.activatedTools ?? [];
    if (activated.length === 0 || this.discoverableByName.size === 0) return this.tools;
    const extra: LLMToolDefinition[] = [];
    for (const name of activated) {
      const tool = this.discoverableByName.get(name);
      if (tool !== undefined) extra.push(tool);
    }
    return extra.length === 0 ? this.tools : [...this.tools, ...extra];
  }

  next(input: AgentDecisionInput): AgentTask {
    const { state, previous, stepContext } = input;
    if (state.status !== 'running') {
      return { type: 'finish', reason: `status:${state.status}` };
    }

    const timeReason = this.budgetExceeded(stepContext);
    if (timeReason !== undefined) return { type: 'finish', reason: timeReason };

    if (previous === undefined) return { type: 'handle_model_call' };

    switch (previous.type) {
      case 'model_call':
        return this.afterModelCall(state, previous);
      case 'tool_call':
        return { type: 'handle_model_call' };
      case 'human_response':
        return this.afterHumanResponse(state, previous.response);
      case 'human_required':
        return { type: 'finish', reason: 'human_required' };
      case 'handoff':
        return { type: 'finish', reason: 'handoff' };
      case 'interrupted':
        return { type: 'finish', reason: previous.reason ?? 'interrupted' };
      case 'finish':
        return {
          type: 'finish',
          content: previous.content,
          ...(previous.reason === undefined ? {} : { reason: previous.reason }),
        };
    }
  }

  private budgetExceeded(stepContext: AgentDecisionInput['stepContext']): string | undefined {
    const { timeLimitMs, startedAt } = stepContext;
    if (timeLimitMs !== undefined && Date.now() - startedAt >= timeLimitMs) {
      return 'time_limit';
    }
    return undefined;
  }

  private afterModelCall(
    state: AgentState,
    result: Extract<AgentTaskResult, { type: 'model_call' }>,
  ): AgentTask {
    const calls = getToolCalls(result.message);
    if (calls.length === 0) return { type: 'finish' };

    const { allowed, blocked } = this.validate(state, calls);
    if (allowed.length === 0) {
      return this.toolTask([], blocked);
    }

    const approvals = allowed.filter((call) => this.needsApproval(call));
    if (approvals.length > 0) {
      const names = approvals.map((call) => call.name).join(', ');
      return {
        type: 'request_approval',
        calls: allowed,
        ...(blocked.length === 0 ? {} : { blocked }),
        reason: `Approval required for: ${names}`,
      };
    }

    return this.toolTask(allowed, blocked);
  }

  private afterHumanResponse(state: AgentState, response: HumanResponse): AgentTask {
    if (response.kind !== 'approve') return { type: 'handle_model_call' };

    const calls = state.pendingToolsCalling ?? [];
    if (response.approved) {
      if (calls.length === 0) return { type: 'handle_model_call' };
      return this.toolTask(calls, []);
    }

    if (calls.length === 0) return { type: 'handle_model_call' };
    const reason = response.reason ?? 'Tool call rejected by user';
    return this.toolTask(
      [],
      calls.map((call) => ({ call, reason })),
    );
  }

  private toolTask(calls: ToolCall[], blocked: readonly BlockedToolCall[]): AgentTask {
    const blockedPart = blocked.length === 0 ? {} : { blocked: [...blocked] };
    const isBatch = calls.length + blocked.length > 1;
    return isBatch
      ? { type: 'handle_tool_call_batch', calls, ...blockedPart, mode: this.toolExecution }
      : { type: 'handle_tool_call', calls, ...blockedPart, mode: this.toolExecution };
  }

  private validate(
    state: AgentState,
    calls: readonly ToolCall[],
  ): { allowed: ToolCall[]; blocked: BlockedToolCall[] } {
    const definitions = new Map(this.toolsFor(state).map((tool) => [tool.name, tool]));
    const signatures = new Map<string, number>();
    for (const existing of state.toolCalls) {
      const key = callSignature(existing);
      signatures.set(key, (signatures.get(key) ?? 0) + 1);
    }

    const allowed: ToolCall[] = [];
    const blocked: BlockedToolCall[] = [];
    for (const call of calls) {
      const definition = definitions.get(call.name);
      if (definition === undefined) {
        blocked.push({ call, reason: `unknown tool "${call.name}"` });
        continue;
      }
      if (isEmptyArgs(call.args) && requiresArgs(definition.parameters)) {
        blocked.push({ call, reason: `tool "${call.name}" requires arguments` });
        continue;
      }
      if (
        this.maxToolCalls !== undefined &&
        state.toolCalls.length + allowed.length >= this.maxToolCalls
      ) {
        blocked.push({ call, reason: 'tool call budget exceeded' });
        continue;
      }
      const signature = callSignature(call);
      const repeats = (signatures.get(signature) ?? 0) + 1;
      if (repeats > this.maxRepeatedToolCalls) {
        blocked.push({ call, reason: `repeated tool call blocked for "${call.name}"` });
        continue;
      }
      signatures.set(signature, repeats);
      allowed.push(call);
    }

    return { allowed, blocked };
  }

  private needsApproval(call: ToolCall): boolean {
    if (this.requireApprovalFor === undefined) return false;
    if (typeof this.requireApprovalFor === 'function') return this.requireApprovalFor(call);
    return this.requireApprovalFor.includes(call.name);
  }
}
