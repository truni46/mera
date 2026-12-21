import { PrimaryAgent } from '../primaryAgent';
import type { PrimaryAgentOptions } from '../primaryAgent';
import type { Agent, AgentModelConfig } from '../../core/agent';
import { createRuntimeContext } from '../../core/context';
import type { AgentEvent } from '../../core/event';
import type { AgentMessage, ToolCallRecord } from '../../core/message';
import { lastAssistantMessage, textFromMessage } from '../../core/messages';
import type { AgentRuntimeHost } from '../../core/ports';
import type { AgentState } from '../../core/state';
import { cloneAgentState, createAgentState } from '../../core/state';
import type { AgentUsage } from '../../core/usage';
import { AgentRuntime } from '../../core/runtime';
import type { AgentStopReason } from '../../loop';
import { TaskScheduler } from '../../scheduler';
import type { ToolExecutionMode } from '../../task';
import { resolveSystemPrompt } from './prompt';
import type { RenderSystemPrompt } from './prompt';

export interface OrchestratorAgentConfig {
  id: string;
  name?: string;
  description?: string;
  instructions?: string | null;
  tools?: PrimaryAgentOptions['tools'];
  modelConfig?: AgentModelConfig;
  calculateCost?: PrimaryAgentOptions['calculateCost'];
  maxToolCalls?: number;
  maxRepeatedToolCalls?: number;
  maxSteps?: number;
  requireApprovalFor?: PrimaryAgentOptions['requireApprovalFor'];
  toolExecution?: ToolExecutionMode;
}

export interface OrchestratorTaskSpec {
  agentId: string;
  instruction: string;
  timeout?: number;
  title?: string;
}

export type OrchestratorInstruction =
  | { type: 'call_agent'; agentId: string; instruction?: string }
  | {
      type: 'parallel_call_agents';
      agentIds: string[];
      instruction?: string;
      disableTools?: boolean;
    }
  | { type: 'delegate'; agentId: string; reason?: string }
  | {
      type: 'exec_async_task';
      agentId: string;
      instruction: string;
      timeout?: number;
      title?: string;
    }
  | { type: 'batch_exec_async_tasks'; tasks: OrchestratorTaskSpec[] }
  | { type: 'finish'; reason: string; content?: string };

export interface AgentCallResult {
  agentId: string;
  content: string;
  success: boolean;
  error?: string;
}

export type OrchestratorResult =
  | { type: 'init' }
  | { type: 'agent_spoke'; agentId: string; content: string; success: boolean; error?: string }
  | { type: 'agents_broadcasted'; results: AgentCallResult[] }
  | { type: 'task_completed'; agentId: string; content: string; success: boolean; error?: string }
  | { type: 'tasks_completed'; results: AgentCallResult[] }
  | { type: 'delegated'; agentId: string; content: string; success: boolean; error?: string };

export interface SupervisorDecisionInput {
  state: AgentState;
  round: number;
  previous?: OrchestratorResult;
}

/** Supervisor brain for orchestrator mode; decides one worker action per call. */
export interface OrchestratorSupervisor {
  decide(
    input: SupervisorDecisionInput,
  ): Promise<OrchestratorInstruction> | OrchestratorInstruction;
}

export interface OrchestratorRuntimeOptions {
  host: AgentRuntimeHost;
  agents: readonly OrchestratorAgentConfig[];
  supervisor: OrchestratorSupervisor;
  /** Maximum supervisor decisions before the run stops; defaults to 10. */
  maxRounds?: number;
  /** Step budget for one worker invocation; defaults to 10. */
  maxStepsPerCall?: number;
  knowledgeContext?: string;
  memoryContext?: string;
  renderSystemPrompt?: RenderSystemPrompt;
  hostForAgent?: (agent: OrchestratorAgentConfig) => AgentRuntimeHost;
  scheduler?: TaskScheduler;
}

export interface OrchestratorRunResult {
  state: AgentState;
  stopReason: AgentStopReason;
  rounds: number;
  steps: number;
  events: AgentEvent[];
  llmAttemptCount: number;
  error?: unknown;
}

interface WorkerOutcome {
  call: AgentCallResult;
  generated: AgentMessage[];
  usage: AgentUsage;
  cost: number;
  toolCalls: ToolCallRecord[];
  steps: number;
  stopReason: AgentStopReason;
  events: AgentEvent[];
  llmAttemptCount: number;
}

interface WorkerInput {
  instruction?: string;
  disableTools?: boolean;
  timeout?: number;
  signal?: AbortSignal;
}

const DEFAULT_MAX_ROUNDS = 10;
const DEFAULT_MAX_STEPS_PER_CALL = 10;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sumUsage(left: AgentUsage, right: AgentUsage): AgentUsage {
  return {
    cachedInputTokens: left.cachedInputTokens + right.cachedInputTokens,
    inputTokens: left.inputTokens + right.inputTokens,
    outputTokens: left.outputTokens + right.outputTokens,
    reasoningTokens: left.reasoningTokens + right.reasoningTokens,
    requests: left.requests + right.requests,
    totalTokens: left.totalTokens + right.totalTokens,
  };
}

function annotateMessages(messages: readonly AgentMessage[], agentName: string): AgentMessage[] {
  return messages.map((message) =>
    message.role === 'assistant' && message.name === undefined
      ? { ...message, name: agentName }
      : { ...message },
  );
}

function requireAgent(
  agents: ReadonlyMap<string, OrchestratorAgentConfig>,
  agentId: string,
): OrchestratorAgentConfig {
  const agent = agents.get(agentId);
  if (agent === undefined) throw new Error(`Unknown orchestrator agent "${agentId}"`);
  return agent;
}

/**
 * Orchestrator multi-agent mode (LobeHub group orchestration pattern): a
 * supervisor decides one action per round — call a worker, broadcast to
 * several workers in parallel, delegate the conversation, run async tasks or
 * finish. Workers run through `AgentRuntime` on cloned group history; their
 * messages, usage and tool records merge back into one shared state.
 */
export class OrchestratorRuntime {
  private readonly options: OrchestratorRuntimeOptions;
  private readonly agents: Map<string, OrchestratorAgentConfig>;
  private readonly scheduler: TaskScheduler;
  private readonly maxRounds: number;
  private readonly maxStepsPerCall: number;

  constructor(options: OrchestratorRuntimeOptions) {
    if (options.agents.length === 0) {
      throw new Error('OrchestratorRuntime requires at least one agent');
    }
    this.options = options;
    this.agents = new Map();
    for (const agent of options.agents) {
      if (this.agents.has(agent.id)) {
        throw new Error(`Duplicate orchestrator agent id "${agent.id}"`);
      }
      this.agents.set(agent.id, agent);
    }
    this.scheduler = options.scheduler ?? new TaskScheduler();
    this.maxRounds = Math.max(0, options.maxRounds ?? DEFAULT_MAX_ROUNDS);
    this.maxStepsPerCall = Math.max(1, options.maxStepsPerCall ?? DEFAULT_MAX_STEPS_PER_CALL);
  }

  private workerTools(agent: OrchestratorAgentConfig, disableTools?: boolean) {
    if (disableTools === true) return [];
    return [...(agent.tools ?? [])];
  }

  private async executeWorker(
    baseState: AgentState,
    agent: OrchestratorAgentConfig,
    input: WorkerInput,
  ): Promise<WorkerOutcome> {
    const tools = this.workerTools(agent, input.disableTools);
    const prompt = resolveSystemPrompt(
      agent,
      tools,
      this.options.knowledgeContext,
      this.options.memoryContext,
      this.options.renderSystemPrompt,
    );
    const history = baseState.messages
      .filter((message) => message.role !== 'system')
      .map((message) => ({ ...message }));
    const instruction =
      input.instruction === undefined || input.instruction.trim() === ''
        ? undefined
        : input.instruction;
    const messages: AgentMessage[] = [];
    if (prompt !== undefined) messages.push({ role: 'system', content: prompt });
    messages.push(...history);
    if (instruction !== undefined) messages.push({ role: 'user', content: instruction });

    const workerState: AgentState = createAgentState({
      messages,
      origin: {
        ...baseState.origin,
        agentId: agent.id,
        agentName: agent.name ?? agent.id,
      },
    });

    const workerAgent: Agent = new PrimaryAgent({
      tools,
      ...(agent.modelConfig === undefined ? {} : { modelConfig: agent.modelConfig }),
      ...(agent.calculateCost === undefined ? {} : { calculateCost: agent.calculateCost }),
      ...(agent.maxToolCalls === undefined ? {} : { maxToolCalls: agent.maxToolCalls }),
      ...(agent.maxRepeatedToolCalls === undefined
        ? {}
        : { maxRepeatedToolCalls: agent.maxRepeatedToolCalls }),
      ...(agent.requireApprovalFor === undefined
        ? {}
        : { requireApprovalFor: agent.requireApprovalFor }),
      ...(agent.toolExecution === undefined ? {} : { toolExecution: agent.toolExecution }),
    });
    const maxSteps = agent.maxSteps ?? this.maxStepsPerCall;
    const baseHost = this.options.hostForAgent?.(agent) ?? this.options.host;
    const hostStream = baseHost.transports.stream;
    const host: AgentRuntimeHost =
      hostStream === undefined
        ? baseHost
        : {
            ...baseHost,
            transports: {
              ...baseHost.transports,
              stream: {
                publish: async (event) => {
                  if (event.type !== 'done') await hostStream.publish(event);
                },
              },
            },
          };
    const runtime = new AgentRuntime(workerAgent, host, { maxSteps });
    const result = await runtime.run(
      workerState,
      createRuntimeContext({
        maxSteps,
        ...(input.signal === undefined ? {} : { signal: input.signal }),
        ...(input.timeout === undefined ? {} : { timeLimitMs: input.timeout }),
      }),
    );

    const generated = annotateMessages(
      result.state.messages.slice(messages.length),
      agent.name ?? agent.id,
    );
    const content = textFromMessage(lastAssistantMessage(result.state.messages));
    const success = result.stopReason === 'done';
    const error = success
      ? undefined
      : result.error instanceof Error
        ? result.error.message
        : `Agent stopped with reason "${result.stopReason}"`;

    return {
      call: {
        agentId: agent.id,
        content,
        success,
        ...(error === undefined ? {} : { error }),
      },
      generated,
      usage: result.state.usage,
      cost: result.state.cost,
      toolCalls: result.state.toolCalls,
      steps: result.steps,
      stopReason: result.stopReason,
      events: result.events.filter((event) => event.type !== 'done'),
      llmAttemptCount: result.llmAttemptCount,
    };
  }

  async run(
    initialState: AgentState,
    context = createRuntimeContext(),
  ): Promise<OrchestratorRunResult> {
    const events: AgentEvent[] = [];
    let state: AgentState = {
      ...cloneAgentState(initialState),
      status: 'running',
      lastModified: Date.now(),
    };
    let llmAttemptCount = 0;
    let round = 0;
    let previous: OrchestratorResult | undefined;

    const emit = async (event: AgentEvent): Promise<void> => {
      events.push(event);
      await this.options.host.transports.stream?.publish(event);
    };

    const mergeOutcome = (outcome: WorkerOutcome): void => {
      state = {
        ...state,
        messages: [...state.messages, ...outcome.generated],
        usage: sumUsage(state.usage, outcome.usage),
        cost: state.cost + outcome.cost,
        toolCalls: [...state.toolCalls, ...outcome.toolCalls],
        stepCount: state.stepCount + outcome.steps,
        lastModified: Date.now(),
      };
      events.push(...outcome.events);
      llmAttemptCount += outcome.llmAttemptCount;
    };

    const emitCall = async (
      agentId: string,
      options: {
        instruction?: string;
        parallel?: boolean;
        async?: boolean;
        title?: string;
      } = {},
    ): Promise<void> => {
      await emit({
        type: 'agent_call',
        agentId,
        ...(options.instruction === undefined ? {} : { instruction: options.instruction }),
        ...(options.parallel === true ? { parallel: true } : {}),
        ...(options.async === true ? { async: true } : {}),
        ...(options.title === undefined ? {} : { title: options.title }),
      });
    };

    const emitResult = async (result: AgentCallResult, asyncTask = false): Promise<void> => {
      await emit({
        type: 'agent_result',
        agentId: result.agentId,
        content: result.content,
        ...(result.error === undefined ? {} : { error: result.error }),
        ...(asyncTask ? { async: true } : {}),
      });
    };

    const finish = async (
      content: string | undefined,
      reason: string,
      stopReason: AgentStopReason,
    ): Promise<OrchestratorRunResult> => {
      const finalContent = content ?? textFromMessage(lastAssistantMessage(state.messages));
      state = { ...state, status: 'done', lastModified: Date.now() };
      await emit({
        type: 'done',
        content: finalContent,
        steps: state.stepCount,
        toolCalls: state.toolCalls,
        reason,
      });
      return {
        state,
        stopReason,
        rounds: round,
        steps: state.stepCount,
        events,
        llmAttemptCount,
      };
    };

    const finishInterrupted = async (): Promise<OrchestratorRunResult> => {
      const reason =
        context.signal === undefined
          ? 'aborted'
          : typeof context.signal.reason === 'string'
            ? context.signal.reason
            : 'aborted';
      state = {
        ...state,
        status: 'interrupted',
        interruptReason: reason,
        lastModified: Date.now(),
      };
      await emit({ type: 'interrupted', reason });
      return {
        state,
        stopReason: 'interrupted',
        rounds: round,
        steps: state.stepCount,
        events,
        llmAttemptCount,
      };
    };

    try {
      for (;;) {
        if (context.signal?.aborted === true) {
          return finishInterrupted();
        }
        if (round >= this.maxRounds) {
          return finish(undefined, 'max_rounds', 'max_rounds');
        }

        const decision = await this.options.supervisor.decide({
          state,
          round,
          ...(previous === undefined ? {} : { previous }),
        });

        switch (decision.type) {
          case 'finish': {
            round += 1;
            return finish(decision.content, decision.reason, 'done');
          }

          case 'call_agent': {
            const agent = requireAgent(this.agents, decision.agentId);
            await emitCall(agent.id, {
              ...(decision.instruction === undefined ? {} : { instruction: decision.instruction }),
            });
            const outcome = await this.executeWorker(state, agent, {
              ...(decision.instruction === undefined ? {} : { instruction: decision.instruction }),
              ...(context.signal === undefined ? {} : { signal: context.signal }),
            });
            mergeOutcome(outcome);
            await emitResult(outcome.call);
            previous = { type: 'agent_spoke', ...outcome.call };
            round += 1;
            continue;
          }

          case 'parallel_call_agents': {
            if (decision.agentIds.length === 0) {
              throw new Error('parallel_call_agents requires at least one agent');
            }
            const agents = decision.agentIds.map((id) => requireAgent(this.agents, id));
            for (const agent of agents) {
              await emitCall(agent.id, {
                parallel: true,
                ...(decision.instruction === undefined
                  ? {}
                  : { instruction: decision.instruction }),
              });
            }
            const scheduled = await this.scheduler.schedule(
              agents.map((agent) => ({
                id: agent.id,
                run: () =>
                  this.executeWorker(state, agent, {
                    ...(decision.instruction === undefined
                      ? {}
                      : { instruction: decision.instruction }),
                    ...(decision.disableTools === true ? { disableTools: true } : {}),
                    ...(context.signal === undefined ? {} : { signal: context.signal }),
                  }),
              })),
              { mode: 'parallel' },
            );
            const results: AgentCallResult[] = [];
            for (let index = 0; index < agents.length; index += 1) {
              const agent = agents[index];
              const item = scheduled[index];
              if (agent === undefined || item === undefined) continue;
              const outcome: WorkerOutcome = item.value ?? {
                call: {
                  agentId: agent.id,
                  content: '',
                  success: false,
                  error: item.error === undefined ? 'Agent call failed' : errorMessage(item.error),
                },
                generated: [],
                usage: {
                  cachedInputTokens: 0,
                  inputTokens: 0,
                  outputTokens: 0,
                  reasoningTokens: 0,
                  requests: 0,
                  totalTokens: 0,
                },
                cost: 0,
                toolCalls: [],
                steps: 0,
                stopReason: 'error',
                events: [],
                llmAttemptCount: 0,
              };
              mergeOutcome(outcome);
              results.push(outcome.call);
              await emitResult(outcome.call);
            }
            previous = { type: 'agents_broadcasted', results };
            round += 1;
            continue;
          }

          case 'delegate': {
            const agent = requireAgent(this.agents, decision.agentId);
            await emitCall(agent.id);
            const outcome = await this.executeWorker(state, agent, {
              ...(context.signal === undefined ? {} : { signal: context.signal }),
            });
            mergeOutcome(outcome);
            await emitResult(outcome.call);
            if (!outcome.call.success) {
              if (outcome.stopReason === 'interrupted') return finishInterrupted();
              throw new Error(
                `Delegated agent "${agent.id}" failed: ${outcome.call.error ?? 'unknown error'}`,
              );
            }
            round += 1;
            return finish(outcome.call.content, `delegated_to_${agent.id}`, 'done');
          }

          case 'exec_async_task': {
            const agent = requireAgent(this.agents, decision.agentId);
            await emitCall(agent.id, {
              instruction: decision.instruction,
              async: true,
              ...(decision.title === undefined ? {} : { title: decision.title }),
            });
            const outcome = await this.executeWorker(state, agent, {
              instruction: decision.instruction,
              ...(decision.timeout === undefined ? {} : { timeout: decision.timeout }),
              ...(context.signal === undefined ? {} : { signal: context.signal }),
            });
            mergeOutcome(outcome);
            await emitResult(outcome.call, true);
            previous = { type: 'task_completed', ...outcome.call };
            round += 1;
            continue;
          }

          case 'batch_exec_async_tasks': {
            if (decision.tasks.length === 0) {
              throw new Error('batch_exec_async_tasks requires at least one task');
            }
            const tasks = decision.tasks.map((task) => ({
              spec: task,
              agent: requireAgent(this.agents, task.agentId),
            }));
            for (const task of tasks) {
              await emitCall(task.agent.id, {
                instruction: task.spec.instruction,
                async: true,
                ...(task.spec.title === undefined ? {} : { title: task.spec.title }),
              });
            }
            const scheduled = await this.scheduler.schedule(
              tasks.map(({ spec, agent }) => ({
                id: spec.agentId,
                run: () =>
                  this.executeWorker(state, agent, {
                    instruction: spec.instruction,
                    ...(spec.timeout === undefined ? {} : { timeout: spec.timeout }),
                    ...(context.signal === undefined ? {} : { signal: context.signal }),
                  }),
              })),
              { mode: 'parallel' },
            );
            const results: AgentCallResult[] = [];
            for (let index = 0; index < tasks.length; index += 1) {
              const task = tasks[index];
              const item = scheduled[index];
              if (task === undefined || item === undefined) continue;
              const outcome: WorkerOutcome = item.value ?? {
                call: {
                  agentId: task.agent.id,
                  content: '',
                  success: false,
                  error: item.error === undefined ? 'Agent task failed' : errorMessage(item.error),
                },
                generated: [],
                usage: {
                  cachedInputTokens: 0,
                  inputTokens: 0,
                  outputTokens: 0,
                  reasoningTokens: 0,
                  requests: 0,
                  totalTokens: 0,
                },
                cost: 0,
                toolCalls: [],
                steps: 0,
                stopReason: 'error',
                events: [],
                llmAttemptCount: 0,
              };
              mergeOutcome(outcome);
              results.push(outcome.call);
              await emitResult(outcome.call, true);
            }
            previous = { type: 'tasks_completed', results };
            round += 1;
            continue;
          }
        }
      }
    } catch (error) {
      console.error('[agent-runtime] orchestrator run failed:', error);
      const message = errorMessage(error);
      state = { ...state, status: 'error', lastModified: Date.now() };
      try {
        await emit({ type: 'error', message });
      } catch (emitError) {
        console.error('[agent-runtime] orchestrator error event publish failed:', emitError);
      }
      return {
        state,
        stopReason: 'error',
        rounds: round,
        steps: state.stepCount,
        events,
        llmAttemptCount,
        error,
      };
    }
  }
}
