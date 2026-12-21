import type { AgentStepResult } from './context';

/**
 * Carries the state and events accumulated before a step failed so the loop
 * can still persist progress and report how many model calls ran.
 */
export class AgentStepError extends Error {
  readonly result: AgentStepResult;

  constructor(message: string, result: AgentStepResult, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'AgentStepError';
    this.result = result;
  }
}
