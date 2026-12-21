import type { AgentTask, AgentTaskResult } from '../task';
import type { AgentEvent } from './event';
import type { AgentState } from './state';

export interface StepContext {
  /** 1-based step being executed. */
  step: number;
  /** Epoch milliseconds when the turn started. */
  startedAt: number;
  maxSteps?: number;
  timeLimitMs?: number;
  signal?: AbortSignal;
}

/**
 * Input for one runtime step. `task` is omitted on the first step so the agent
 * decides; `previous` carries the result the agent should react to.
 */
export interface AgentRuntimeContext extends StepContext {
  task?: AgentTask;
  previous?: AgentTaskResult;
}

export interface AgentStepResult {
  state: AgentState;
  /** The next task to run, or undefined when the turn is terminal. */
  nextContext?: AgentRuntimeContext;
  events: AgentEvent[];
  /** Model calls actually attempted during this step. */
  llmAttemptCount: number;
}

export interface CreateRuntimeContextOptions {
  task?: AgentTask;
  previous?: AgentTaskResult;
  startedAt?: number;
  maxSteps?: number;
  timeLimitMs?: number;
  signal?: AbortSignal;
}

/** Creates a context with a zeroed step counter; `step()` fills the step. */
export function createRuntimeContext(
  options: CreateRuntimeContextOptions = {},
): AgentRuntimeContext {
  return {
    step: 0,
    startedAt: options.startedAt ?? Date.now(),
    ...(options.task === undefined ? {} : { task: options.task }),
    ...(options.previous === undefined ? {} : { previous: options.previous }),
    ...(options.maxSteps === undefined ? {} : { maxSteps: options.maxSteps }),
    ...(options.timeLimitMs === undefined ? {} : { timeLimitMs: options.timeLimitMs }),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  };
}
