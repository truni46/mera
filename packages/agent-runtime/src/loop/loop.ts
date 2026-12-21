import type { AgentRuntimeContext, AgentStepResult } from '../core/context';
import { AgentStepError } from '../core/errors';
import type { AgentEvent } from '../core/event';
import type { AgentState } from '../core/state';

export type AgentStopReason =
  | 'done'
  | 'error'
  | 'interrupted'
  | 'parked'
  | 'handoff'
  | 'cost_limit'
  | 'max_steps'
  | 'max_rounds'
  | 'no_next_context';

export interface RunAgentLoopOptions {
  step: (state: AgentState, context: AgentRuntimeContext) => Promise<AgentStepResult>;
  state: AgentState;
  context: AgentRuntimeContext;
  maxSteps?: number;
  costLimit?: number;
  signal?: AbortSignal;
  /** Publishes loop-generated events (for example a pre-step interrupt). */
  onEvent?: (event: AgentEvent) => Promise<void> | void;
}

export interface AgentLoopResult {
  state: AgentState;
  stopReason: AgentStopReason;
  steps: number;
  events: AgentEvent[];
  llmAttemptCount: number;
  error?: unknown;
}

function abortReason(signal: AbortSignal): string {
  return typeof signal.reason === 'string' ? signal.reason : 'aborted';
}

/**
 * Shared loop across hosts. It owns only stop conditions and the next context;
 * host-specific persistence and tracing stay inside the `step` callback.
 */
export async function runAgentLoop(options: RunAgentLoopOptions): Promise<AgentLoopResult> {
  let state = options.state;
  let context = options.context;
  const events: AgentEvent[] = [];
  let llmAttemptCount = 0;
  const signal = options.signal ?? context.signal;

  const result = (stopReason: AgentStopReason, error?: unknown): AgentLoopResult => ({
    state,
    stopReason,
    steps: state.stepCount,
    events,
    llmAttemptCount,
    ...(error === undefined ? {} : { error }),
  });

  const interrupt = async (): Promise<AgentLoopResult> => {
    const reason = signal === undefined ? 'aborted' : abortReason(signal);
    const event: AgentEvent = { type: 'interrupted', reason };
    events.push(event);
    state = { ...state, status: 'interrupted', interruptReason: reason, lastModified: Date.now() };
    try {
      await options.onEvent?.(event);
    } catch (error) {
      console.error('[agent-runtime] failed to publish interrupted event:', error);
    }
    return result('interrupted');
  };

  for (;;) {
    if (signal?.aborted === true) return interrupt();
    if (options.maxSteps !== undefined && state.stepCount >= options.maxSteps) {
      return result('max_steps');
    }
    if (options.costLimit !== undefined && state.cost >= options.costLimit) {
      return result('cost_limit');
    }

    let stepResult: AgentStepResult;
    try {
      stepResult = await options.step(state, context);
    } catch (error) {
      if (error instanceof AgentStepError) {
        events.push(...error.result.events);
        llmAttemptCount += error.result.llmAttemptCount;
        state = error.result.state;
        return result('error', error);
      }
      return result('error', error);
    }

    events.push(...stepResult.events);
    llmAttemptCount += stepResult.llmAttemptCount;
    state = stepResult.state;

    if (state.status === 'waiting_for_human' || state.status === 'waiting_for_async_tool') {
      return result('parked');
    }
    if (state.status === 'waiting_for_handoff') return result('handoff');
    if (state.status === 'interrupted') return result('interrupted');
    if (state.status === 'done') return result('done');
    if (state.status === 'error') return result('error');
    if (options.costLimit !== undefined && state.cost >= options.costLimit) {
      return result('cost_limit');
    }
    if (stepResult.nextContext === undefined) return result('no_next_context');
    if (options.maxSteps !== undefined && state.stepCount >= options.maxSteps) {
      return result('max_steps');
    }
    context = stepResult.nextContext;
  }
}
