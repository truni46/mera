import { builtInExecutors } from '../executor';
import type { Executor, ExecutorContext, ExecutorMap } from '../executor/types';
import { errorRecord, orderByModelCall } from '../executor/toolHelpers';
import { runAgentLoop, type AgentLoopResult } from '../loop';
import { TaskScheduler } from '../scheduler';
import type { AgentTask, AgentTaskResult, AgentTaskType, HumanResponse } from '../task';
import type { Agent, AgentDecisionInput } from './agent';
import type { AgentRuntimeContext, AgentStepResult, StepContext } from './context';
import { createRuntimeContext } from './context';
import { AgentStepError } from './errors';
import type { AgentEvent } from './event';
import { toolResultMessage } from './messages';
import type { AgentRuntimeHost } from './ports';
import type { AgentState } from './state';
import { cloneAgentState } from './state';
import type { AsyncToolResult, ToolCall, ToolCallRecord } from './message';

export interface AgentRuntimeConfig {
  maxSteps?: number;
  timeLimitMs?: number;
  costLimit?: number;
  executors?: ExecutorMap;
  scheduler?: TaskScheduler;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function signalReason(signal?: AbortSignal): string {
  return typeof signal?.reason === 'string' ? signal.reason : 'aborted';
}

/**
 * The engine. It executes one task per step, applies the resulting state
 * patch, and asks the agent for the next task. Host IO lives behind ports, so
 * the runtime stays pure and testable.
 */
export class AgentRuntime {
  private readonly agent: Agent;
  private readonly host: AgentRuntimeHost;
  private readonly config: AgentRuntimeConfig;
  private readonly scheduler: TaskScheduler;
  private active?: AbortController;

  constructor(agent: Agent, host: AgentRuntimeHost, config: AgentRuntimeConfig = {}) {
    this.agent = agent;
    this.host = host;
    this.config = config;
    this.scheduler = config.scheduler ?? new TaskScheduler();
  }

  /**
   * Runs one step: decide the task when the context has none, execute it, then
   * return the new state and the context for the next step.
   */
  async step(state: AgentState, context: AgentRuntimeContext): Promise<AgentStepResult> {
    const events: AgentEvent[] = [];
    let current = cloneAgentState(state);
    const step = current.stepCount + 1;
    current.stepCount = step;
    current.lastModified = Date.now();

    const stepContext: StepContext = {
      step,
      startedAt: context.startedAt,
      ...(context.maxSteps === undefined ? {} : { maxSteps: context.maxSteps }),
      ...(context.timeLimitMs === undefined ? {} : { timeLimitMs: context.timeLimitMs }),
      ...(context.signal === undefined ? {} : { signal: context.signal }),
    };
    const previous = context.previous;
    const task = context.task ?? this.decide(current, stepContext, previous);
    const runtimeContext: AgentRuntimeContext = {
      ...stepContext,
      task,
      ...(previous === undefined ? {} : { previous }),
    };

    let llmAttemptCount = 0;
    const conversationId = this.host.operation.conversationId ?? current.origin.conversationId;
    const lifecycleInput = {
      operationId: this.host.operation.operationId,
      ...(conversationId === undefined ? {} : { conversationId }),
      step,
      state: current,
      context: runtimeContext,
    };

    const emit = async (event: AgentEvent): Promise<void> => {
      events.push(event);
      await this.host.transports.stream?.publish(event);
      try {
        await this.host.lifecycle?.onEvent?.(event, current);
      } catch (error) {
        console.error('[agent-runtime] lifecycle onEvent failed:', error);
      }
    };

    const executorContext: ExecutorContext = {
      agent: this.agent,
      host: this.host,
      state: current,
      context: runtimeContext,
      stepContext,
      scheduler: this.scheduler,
      emit,
      recordLlmAttempt: () => {
        llmAttemptCount += 1;
      },
    };

    try {
      await this.host.lifecycle?.onStepStart?.(lifecycleInput);
      if (step === 1) await emit({ type: 'init', origin: current.origin });
      await emit({ type: 'step', step });
      await emit({ type: 'task_start', task: task.type, step });

      const executor = this.resolveExecutor(task.type);
      const execution = await executor(task, executorContext);
      if (execution.state !== undefined) {
        current = { ...current, ...execution.state, lastModified: Date.now() };
      }
      await emit({ type: 'task_end', task: task.type, step, result: execution.result.type });

      let nextContext: AgentRuntimeContext | undefined;
      if (current.status === 'running') {
        const nextStep = step + 1;
        const nextStepContext: StepContext = { ...stepContext, step: nextStep };
        const nextTask = this.decide(current, nextStepContext, execution.result);
        nextContext = {
          ...nextStepContext,
          task: nextTask,
          previous: execution.result,
        };
      }

      const result: AgentStepResult = {
        state: current,
        events,
        llmAttemptCount,
        ...(nextContext === undefined ? {} : { nextContext }),
      };
      try {
        await this.host.lifecycle?.onStepEnd?.({ ...lifecycleInput, state: current, result });
      } catch (error) {
        console.error('[agent-runtime] lifecycle onStepEnd failed:', error);
      }
      return result;
    } catch (error) {
      const aborted =
        stepContext.signal?.aborted === true ||
        (error instanceof Error && error.name === 'AbortError');
      if (aborted) {
        const reason = signalReason(stepContext.signal);
        const abortedTools = this.abortPendingTools(current, reason);
        for (const record of abortedTools.records) {
          try {
            await emit({ type: 'tool_result', call: record });
          } catch (emitError) {
            console.error('[agent-runtime] aborted tool result publish failed:', emitError);
          }
        }
        current = {
          ...abortedTools.state,
          status: 'interrupted',
          interruptReason: reason,
          lastModified: Date.now(),
        };
        try {
          await emit({ type: 'interrupted', reason });
        } catch (emitError) {
          console.error('[agent-runtime] interrupted event publish failed:', emitError);
        }
        const result: AgentStepResult = { state: current, events, llmAttemptCount };
        try {
          await this.host.lifecycle?.onStepEnd?.({
            ...lifecycleInput,
            state: current,
            result,
            error,
          });
        } catch (hookError) {
          console.error('[agent-runtime] lifecycle onStepEnd failed:', hookError);
        }
        return result;
      }

      const message = errorMessage(error);
      current = { ...current, status: 'error', lastModified: Date.now() };
      try {
        await emit({ type: 'error', message });
      } catch (emitError) {
        console.error('[agent-runtime] error event publish failed:', emitError);
      }
      const result: AgentStepResult = { state: current, events, llmAttemptCount };
      try {
        await this.host.lifecycle?.onStepEnd?.({
          ...lifecycleInput,
          state: current,
          result,
          error,
        });
      } catch (hookError) {
        console.error('[agent-runtime] lifecycle onStepEnd failed:', hookError);
      }
      throw new AgentStepError(message, result, { cause: error });
    }
  }

  /** Runs the loop until the turn is done, parked, interrupted or limited. */
  async run(
    state: AgentState,
    context: AgentRuntimeContext = createRuntimeContext(),
  ): Promise<AgentLoopResult> {
    const maxSteps = this.config.maxSteps ?? context.maxSteps;
    const timeLimitMs = this.config.timeLimitMs ?? context.timeLimitMs;
    const controller = new AbortController();
    const external = context.signal;
    const forward = () => controller.abort(external?.reason);
    if (external?.aborted === true) controller.abort(external.reason);
    else external?.addEventListener('abort', forward, { once: true });

    this.active = controller;
    try {
      return await runAgentLoop({
        step: (current, currentContext) =>
          this.step(current, { ...currentContext, signal: controller.signal }),
        state,
        context: {
          ...context,
          ...(maxSteps === undefined ? {} : { maxSteps }),
          ...(timeLimitMs === undefined ? {} : { timeLimitMs }),
          signal: controller.signal,
        },
        ...(maxSteps === undefined ? {} : { maxSteps }),
        ...(this.config.costLimit === undefined ? {} : { costLimit: this.config.costLimit }),
        signal: controller.signal,
        onEvent: async (event) => {
          await this.host.transports.stream?.publish(event);
        },
      });
    } finally {
      external?.removeEventListener('abort', forward);
      if (this.active === controller) this.active = undefined;
    }
  }

  /** Aborts the active run; the loop resolves with stopReason "interrupted". */
  interrupt(reason = 'interrupted'): void {
    this.active?.abort(reason);
  }

  /** Resumes a parked or interrupted turn with the user's answer. */
  async resume(state: AgentState, response?: HumanResponse): Promise<AgentLoopResult> {
    let current = cloneAgentState(state);
    let previous: AgentTaskResult;

    if (current.status === 'waiting_for_human') {
      const request = current.pendingHumanRequest;
      if (request === undefined) {
        throw new Error('Cannot resume: state has no pending human request');
      }
      const { pendingHumanRequest: _cleared, ...rest } = current;
      current = { ...rest, status: 'running', pendingHandoff: undefined, lastModified: Date.now() };

      if (request.kind === 'approve') {
        if (response === undefined || response.kind !== 'approve') {
          throw new Error('Cannot resume: an approve response is required');
        }
        previous = { type: 'human_response', response };
      } else if (request.kind === 'prompt') {
        if (response === undefined || response.kind !== 'prompt') {
          throw new Error('Cannot resume: a prompt response is required');
        }
        previous = { type: 'human_response', response };
        current = {
          ...current,
          messages: [...current.messages, { role: 'user', content: response.value }],
        };
      } else {
        if (response === undefined || response.kind !== 'select') {
          throw new Error('Cannot resume: a select response is required');
        }
        previous = { type: 'human_response', response };
        current = {
          ...current,
          messages: [...current.messages, { role: 'user', content: response.value }],
        };
      }
    } else if (current.status === 'interrupted') {
      const reason = current.interruptReason ?? 'interrupted';
      previous = { type: 'interrupted', reason };
      const abortedTools = this.abortPendingTools(current, reason);
      const { interruptReason: _reason, ...rest } = abortedTools.state;
      current = { ...rest, status: 'running', pendingHandoff: undefined, lastModified: Date.now() };
    } else if (current.status === 'waiting_for_async_tool') {
      throw new Error(
        'Cannot resume state with status "waiting_for_async_tool": use resumeAsyncTool',
      );
    } else if (current.status === 'waiting_for_handoff') {
      throw new Error(
        'Cannot resume state with status "waiting_for_handoff": use a handoff runtime',
      );
    } else {
      throw new Error(`Cannot resume state with status "${current.status}"`);
    }

    const event: AgentEvent = { type: 'resumed' };
    await this.host.transports.stream?.publish(event);
    const result = await this.run(
      current,
      createRuntimeContext({ previous, startedAt: Date.now() }),
    );
    return { ...result, events: [event, ...result.events] };
  }

  /**
   * Resumes a batch parked on async tools. The host can submit one or more
   * completed results; if calls are still pending the turn stays parked, and
   * once all are resolved the combined tool messages are appended in model
   * call order before the loop continues.
   */
  async resumeAsyncTool(
    state: AgentState,
    results: readonly AsyncToolResult[],
  ): Promise<AgentLoopResult> {
    if (state.status !== 'waiting_for_async_tool') {
      throw new Error(`Cannot resume async tool with status "${state.status}"`);
    }
    const batch = state.pendingToolBatch;
    if (batch === undefined) {
      throw new Error('Cannot resume async tool: state has no pending tool batch');
    }

    const pendingById = new Map(batch.pending.map((call) => [call.id, call]));
    const resultById = new Map<string, AsyncToolResult>();
    for (const result of results) {
      if (!pendingById.has(result.id)) {
        throw new Error(`Cannot resume async tool: unknown pending tool call "${result.id}"`);
      }
      resultById.set(result.id, result);
    }

    const newRecords: ToolCallRecord[] = [];
    const remaining: ToolCall[] = [];
    for (const call of batch.pending) {
      const result = resultById.get(call.id);
      if (result === undefined) {
        remaining.push(call);
        continue;
      }
      newRecords.push(
        result.error === true
          ? errorRecord(call, result.output)
          : { ...call, output: result.output, error: false },
      );
    }

    const merged = orderByModelCall([...batch.records, ...newRecords], state);
    const events: AgentEvent[] = [];
    const publish = async (event: AgentEvent): Promise<void> => {
      events.push(event);
      await this.host.transports.stream?.publish(event);
    };

    if (remaining.length > 0) {
      for (const record of newRecords) {
        await publish({ type: 'tool_result', call: record });
      }
      await publish({ type: 'tool_pending', calls: remaining });
      return {
        state: {
          ...state,
          pendingToolBatch: { records: merged, pending: remaining },
          lastModified: Date.now(),
        },
        stopReason: 'parked',
        steps: state.stepCount,
        events,
        llmAttemptCount: 0,
      };
    }

    const { pendingToolBatch: _pending, ...rest } = state;
    const current: AgentState = {
      ...rest,
      status: 'running',
      lastModified: Date.now(),
      messages: [
        ...state.messages,
        ...merged.map((record) => toolResultMessage(record, record.output, record.error)),
      ],
      toolCalls: [...state.toolCalls, ...merged],
    };

    await publish({ type: 'resumed' });
    for (const record of newRecords) {
      await publish({ type: 'tool_result', call: record });
    }

    const result = await this.run(
      current,
      createRuntimeContext({
        previous: { type: 'tool_call', records: merged },
        startedAt: Date.now(),
      }),
    );
    return { ...result, events: [...events, ...result.events] };
  }

  /** Ends the turn immediately with an optional final content and reason. */
  async finish(state: AgentState, content?: string, reason?: string): Promise<AgentStepResult> {
    return this.step(
      state,
      createRuntimeContext({
        task: {
          type: 'finish',
          ...(content === undefined ? {} : { content }),
          ...(reason === undefined ? {} : { reason }),
        },
        startedAt: Date.now(),
      }),
    );
  }

  /** Parks the turn until the user approves or rejects the tool calls. */
  async requestApproval(
    state: AgentState,
    calls: readonly ToolCall[],
    reason?: string,
  ): Promise<AgentStepResult> {
    return this.step(
      state,
      createRuntimeContext({
        task: {
          type: 'request_approval',
          calls: [...calls],
          ...(reason === undefined ? {} : { reason }),
        },
        startedAt: Date.now(),
      }),
    );
  }

  /** Parks the turn until the user types a free-form answer. */
  async requestPrompt(state: AgentState, prompt: string): Promise<AgentStepResult> {
    return this.step(
      state,
      createRuntimeContext({ task: { type: 'request_prompt', prompt }, startedAt: Date.now() }),
    );
  }

  /** Parks the turn until the user picks one of the options. */
  async requestSelect(
    state: AgentState,
    prompt: string,
    options: readonly string[],
  ): Promise<AgentStepResult> {
    return this.step(
      state,
      createRuntimeContext({
        task: { type: 'request_select', prompt, options: [...options] },
        startedAt: Date.now(),
      }),
    );
  }

  private decide(
    state: AgentState,
    stepContext: StepContext,
    previous?: AgentTaskResult,
  ): AgentTask {
    const input: AgentDecisionInput = {
      state,
      stepContext,
      ...(previous === undefined ? {} : { previous }),
    };
    return this.agent.next(input);
  }

  private resolveExecutor(type: AgentTaskType): Executor {
    const executor = this.config.executors?.[type] ?? builtInExecutors[type];
    if (executor === undefined) {
      throw new Error(`No executor registered for task "${type}"`);
    }
    return executor;
  }

  private abortPendingTools(
    state: AgentState,
    reason: string,
  ): { state: AgentState; records: ToolCallRecord[] } {
    const pending = state.pendingToolsCalling ?? [];
    const records: ToolCallRecord[] = pending.map((call) => ({
      ...call,
      output: `Error: ${reason}`,
      error: true,
    }));
    const { pendingHumanRequest: _human, pendingToolsCalling: _tools, ...rest } = state;
    if (records.length === 0) return { state: rest, records };
    return {
      state: {
        ...rest,
        messages: [
          ...state.messages,
          ...records.map((record) => toolResultMessage(record, record.output, record.error)),
        ],
        toolCalls: [...state.toolCalls, ...records],
      },
      records,
    };
  }
}
