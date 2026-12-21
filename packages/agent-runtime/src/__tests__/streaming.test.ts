import { describe, expect, it, vi } from 'vitest';
import {
  AgentRuntime,
  PrimaryAgent,
  createChatState,
  createRuntimeContext,
  type LLMStreamEvent,
  type LLMToolDefinition,
} from '../index';
import { RecordingTools, createHost, createRecordingLLM } from './support';

const echoTool: LLMToolDefinition = {
  name: 'echo',
  description: 'Echo a value',
  parameters: {
    type: 'object',
    properties: { value: { type: 'string' } },
    required: ['value'],
  },
};

function eventTypes(result: { events: { type: string }[] }): string[] {
  return result.events.map((event) => event.type);
}

describe('LLM streaming', () => {
  it('retries after empty chunks and discarded tool-call fragments before any output', async () => {
    const waitForRetry = vi.fn();
    const { llm, traces } = createRecordingLLM({
      script: [
        async function* (): AsyncIterable<LLMStreamEvent> {
          yield { type: 'text', data: '' };
          yield {
            type: 'tool_calls',
            data: [{ arguments: '{"value":', id: 'c1', index: 0, name: 'echo' }],
          };
          yield { type: 'reasoning', data: '' };
          throw new Error('connection reset');
        },
        async function* (): AsyncIterable<LLMStreamEvent> {
          yield { type: 'text', data: 'Hel' };
          yield { type: 'text', data: 'lo' };
          yield { type: 'usage', data: { inputTokens: 4, outputTokens: 2, totalTokens: 6 } };
          yield { type: 'stop', data: 'stop' };
        },
      ],
      retryPolicy: { maxAttempts: 2, waitForRetry },
      trace: true,
    });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(
      new PrimaryAgent({
        modelConfig: { model: 'gpt-x', provider: 'openai' },
        tools: [echoTool],
      }),
      host,
    );

    const result = await runtime.run(createChatState({ input: 'Hi' }), createRuntimeContext());

    expect(result.stopReason).toBe('done');
    expect(llm.requests).toHaveLength(2);
    expect(waitForRetry).toHaveBeenCalledWith(1, expect.any(Error));
    expect(eventTypes(result)).toEqual([
      'init',
      'step',
      'task_start',
      'llm_start',
      'stream_retry',
      'text',
      'text',
      'llm_result',
      'task_end',
      'step',
      'task_start',
      'done',
      'task_end',
    ]);
    expect(result.events.filter((event) => event.type === 'text')).toEqual([
      { type: 'text', text: 'Hel' },
      { type: 'text', text: 'lo' },
    ]);
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({ firstChunk: 1, runs: 2, closed: 1 });
    expect(traces[0]?.results).toEqual([
      {
        finishReason: 'stop',
        toolCallCount: 0,
        usage: { inputTokens: 4, outputTokens: 2, totalTokens: 6 },
      },
    ]);
  });

  it('does not retry after non-empty content was streamed to the caller', async () => {
    const waitForRetry = vi.fn();
    const { llm, traces } = createRecordingLLM({
      script: [
        async function* (): AsyncIterable<LLMStreamEvent> {
          yield { type: 'text', data: 'par' };
          throw new Error('stream cut');
        },
        async function* (): AsyncIterable<LLMStreamEvent> {
          yield { type: 'text', data: 'unused' };
          yield { type: 'stop', data: 'stop' };
        },
      ],
      retryPolicy: { maxAttempts: 3, waitForRetry },
      trace: true,
    });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);

    const result = await runtime.run(createChatState({ input: 'Hi' }), createRuntimeContext());

    expect(result.stopReason).toBe('error');
    expect(llm.requests).toHaveLength(1);
    expect(waitForRetry).not.toHaveBeenCalled();
    expect(eventTypes(result)).toEqual([
      'init',
      'step',
      'task_start',
      'llm_start',
      'text',
      'error',
    ]);
    expect(result.events.at(-1)).toMatchObject({ message: 'stream cut', type: 'error' });
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({ firstChunk: 1, runs: 1, closed: 1 });
    expect(traces[0]?.lastError).toBeInstanceOf(Error);
    expect(traces[0]?.results).toEqual([]);
  });

  it('records the first chunk only when non-empty content is emitted', async () => {
    const { llm, traces } = createRecordingLLM({
      script: [
        async function* (): AsyncIterable<LLMStreamEvent> {
          yield { type: 'text', data: '' };
          yield { type: 'reasoning', data: '' };
          yield { type: 'text', data: 'Hi' };
          yield { type: 'stop', data: 'stop' };
        },
      ],
      trace: true,
    });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);

    const result = await runtime.run(createChatState({ input: 'Hi' }), createRuntimeContext());

    expect(result.stopReason).toBe('done');
    expect(traces[0]).toMatchObject({ firstChunk: 1, runs: 1, closed: 1 });
    expect(result.events.filter((event) => event.type === 'text')).toEqual([
      { type: 'text', text: 'Hi' },
    ]);
  });

  it('accumulates partial tool-call deltas across chunks', async () => {
    const { llm } = createRecordingLLM({
      script: [
        async function* (): AsyncIterable<LLMStreamEvent> {
          yield {
            type: 'tool_calls',
            data: [{ arguments: '{"value":', id: 'c1', index: 0, name: 'echo' }],
          };
          yield { type: 'tool_calls', data: [{ arguments: '"hi"}', index: 0 }] };
          yield { type: 'stop', data: 'tool_calls' };
        },
        { text: 'Done' },
      ],
    });
    const tools = new RecordingTools();
    const { host } = createHost({ llm, tools });
    const runtime = new AgentRuntime(new PrimaryAgent({ tools: [echoTool] }), host);

    const result = await runtime.run(
      createChatState({ input: 'Run echo' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(tools.calls).toEqual([{ args: { value: 'hi' }, id: 'c1', name: 'echo' }]);
    expect(result.state.toolCalls[0]).toMatchObject({ args: { value: 'hi' }, id: 'c1' });
  });

  it('stops consuming the stream when the operation is aborted', async () => {
    const controller = new AbortController();
    const { llm, traces } = createRecordingLLM({
      script: [
        async function* (): AsyncIterable<LLMStreamEvent> {
          yield { type: 'text', data: 'A' };
          controller.abort('stop');
          yield { type: 'text', data: 'late' };
          yield { type: 'stop', data: 'stop' };
        },
      ],
      retryPolicy: { maxAttempts: 2 },
      trace: true,
    });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);

    const result = await runtime.run(
      createChatState({ input: 'Hi' }),
      createRuntimeContext({ signal: controller.signal }),
    );

    expect(result.stopReason).toBe('interrupted');
    expect(result.state.status).toBe('interrupted');
    expect(result.state.interruptReason).toBe('stop');
    expect(eventTypes(result)).toEqual([
      'init',
      'step',
      'task_start',
      'llm_start',
      'text',
      'interrupted',
    ]);
    expect(llm.requests).toHaveLength(1);
    expect(traces[0]).toMatchObject({ firstChunk: 1, runs: 1, closed: 1 });
    expect(traces[0]?.lastError).toBeInstanceOf(Error);
  });

  it('keeps a single trace across retries until the final result', async () => {
    let calls = 0;
    const { llm, traces } = createRecordingLLM({
      script: [
        async function* (): AsyncIterable<LLMStreamEvent> {
          calls += 1;
          throw new Error('first');
        },
        async function* (): AsyncIterable<LLMStreamEvent> {
          calls += 1;
          yield { type: 'text', data: 'ok' };
          yield { type: 'usage', data: { inputTokens: 1, outputTokens: 1, totalTokens: 2 } };
          yield { type: 'stop', data: 'stop' };
        },
      ],
      retryPolicy: {
        maxAttempts: 3,
        shouldRetry: (error, attempt) => attempt < 2 && error instanceof Error,
      },
      trace: true,
    });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);

    const result = await runtime.run(createChatState({ input: 'Hi' }), createRuntimeContext());

    expect(calls).toBe(2);
    expect(result.stopReason).toBe('done');
    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({ firstChunk: 1, runs: 2, closed: 1 });
    expect(traces[0]?.lastError).toBeUndefined();
    expect(traces[0]?.results).toHaveLength(1);
  });
});
