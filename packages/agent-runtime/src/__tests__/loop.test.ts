import { describe, expect, it } from 'vitest';
import {
  AgentStepError,
  createAgentState,
  createRuntimeContext,
  runAgentLoop,
  type AgentState,
  type AgentStepResult,
} from '../index';

function runningStep(
  state: AgentState,
  context: ReturnType<typeof createRuntimeContext>,
): Promise<AgentStepResult> {
  const nextState: AgentState = { ...state, stepCount: state.stepCount + 1 };
  return Promise.resolve({
    state: nextState,
    nextContext: { ...context, step: nextState.stepCount },
    events: [{ type: 'step' as const, step: nextState.stepCount }],
    llmAttemptCount: 1,
  });
}

describe('runAgentLoop', () => {
  it('runs steps until the state is done and aggregates progress', async () => {
    let calls = 0;
    const step = async (
      state: AgentState,
      context: ReturnType<typeof createRuntimeContext>,
    ): Promise<AgentStepResult> => {
      calls += 1;
      const nextState: AgentState = {
        ...state,
        stepCount: state.stepCount + 1,
        cost: state.cost + 1,
        status: calls === 2 ? 'done' : 'running',
      };
      return {
        state: nextState,
        events: [{ type: 'step', step: nextState.stepCount }],
        llmAttemptCount: 1,
        ...(nextState.status === 'running'
          ? { nextContext: { ...context, step: nextState.stepCount } }
          : {}),
      };
    };

    const result = await runAgentLoop({
      step,
      state: createAgentState(),
      context: createRuntimeContext(),
    });

    expect(result.stopReason).toBe('done');
    expect(result.steps).toBe(2);
    expect(result.llmAttemptCount).toBe(2);
    expect(result.events).toEqual([
      { type: 'step', step: 1 },
      { type: 'step', step: 2 },
    ]);
  });

  it('stops at maxSteps before starting another step', async () => {
    const result = await runAgentLoop({
      step: runningStep,
      state: createAgentState(),
      context: createRuntimeContext(),
      maxSteps: 2,
    });

    expect(result.stopReason).toBe('max_steps');
    expect(result.steps).toBe(2);
    expect(result.events).toHaveLength(2);
  });

  it('stops when the accumulated cost reaches the limit', async () => {
    const step = async (state: AgentState): Promise<AgentStepResult> => ({
      state: { ...state, stepCount: state.stepCount + 1, cost: 1 },
      events: [],
      llmAttemptCount: 1,
    });

    const result = await runAgentLoop({
      step,
      state: createAgentState(),
      context: createRuntimeContext(),
      costLimit: 0.5,
    });

    expect(result.stopReason).toBe('cost_limit');
    expect(result.state.cost).toBe(1);
    expect(result.steps).toBe(1);
  });

  it('stops with parked when the step waits for a human', async () => {
    const step = async (state: AgentState): Promise<AgentStepResult> => ({
      state: { ...state, stepCount: state.stepCount + 1, status: 'waiting_for_human' },
      events: [],
      llmAttemptCount: 0,
    });

    const result = await runAgentLoop({
      step,
      state: createAgentState(),
      context: createRuntimeContext(),
    });

    expect(result.stopReason).toBe('parked');
    expect(result.state.status).toBe('waiting_for_human');
  });

  it('interrupts before the first step when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort('stop');
    const published: unknown[] = [];

    const result = await runAgentLoop({
      step: async () => {
        throw new Error('must not run');
      },
      state: createAgentState(),
      context: createRuntimeContext(),
      signal: controller.signal,
      onEvent: (event) => {
        published.push(event);
      },
    });

    expect(result.stopReason).toBe('interrupted');
    expect(result.state.status).toBe('interrupted');
    expect(result.state.interruptReason).toBe('stop');
    expect(result.events).toEqual([{ type: 'interrupted', reason: 'stop' }]);
    expect(published).toEqual(result.events);
  });

  it('surfaces generic step errors', async () => {
    const result = await runAgentLoop({
      step: async () => {
        throw new Error('boom');
      },
      state: createAgentState(),
      context: createRuntimeContext(),
    });

    expect(result.stopReason).toBe('error');
    expect(result.error).toBeInstanceOf(Error);
  });

  it('keeps accumulated progress from AgentStepError', async () => {
    const failedState: AgentState = { ...createAgentState(), stepCount: 1, status: 'error' };
    const result = await runAgentLoop({
      step: async () => {
        throw new AgentStepError('boom', {
          state: failedState,
          events: [{ type: 'error', message: 'boom' }],
          llmAttemptCount: 2,
        });
      },
      state: createAgentState(),
      context: createRuntimeContext(),
    });

    expect(result.stopReason).toBe('error');
    expect(result.state).toBe(failedState);
    expect(result.events).toEqual([{ type: 'error', message: 'boom' }]);
    expect(result.llmAttemptCount).toBe(2);
  });

  it('stops with no_next_context when a running step has no continuation', async () => {
    const result = await runAgentLoop({
      step: async (state) => ({
        state: { ...state, stepCount: state.stepCount + 1 },
        events: [],
        llmAttemptCount: 0,
      }),
      state: createAgentState(),
      context: createRuntimeContext(),
    });

    expect(result.stopReason).toBe('no_next_context');
  });
});
