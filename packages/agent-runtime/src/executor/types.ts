import type { Agent } from '../core/agent';
import type { AgentRuntimeContext, StepContext } from '../core/context';
import type { AgentEvent } from '../core/event';
import type { AgentRuntimeHost } from '../core/ports';
import type { AgentState } from '../core/state';
import type { TaskScheduler } from '../scheduler';
import type { AgentTask, AgentTaskResult, AgentTaskType } from '../task';

export interface ExecutorContext {
  readonly agent: Agent;
  readonly host: AgentRuntimeHost;
  readonly state: AgentState;
  readonly context: AgentRuntimeContext;
  readonly stepContext: StepContext;
  readonly scheduler: TaskScheduler;
  emit(event: AgentEvent): Promise<void>;
  recordLlmAttempt(): void;
}

export interface TaskExecutionResult {
  /** Patch merged into the state after the task succeeds. */
  state?: Partial<AgentState>;
  /** Result handed back to the agent so it can decide the next task. */
  result: AgentTaskResult;
}

export type Executor = (
  task: AgentTask,
  context: ExecutorContext,
) => Promise<TaskExecutionResult> | TaskExecutionResult;

export type ExecutorMap = Partial<Record<AgentTaskType, Executor>>;
