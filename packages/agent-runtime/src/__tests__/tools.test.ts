import { describe, expect, it } from 'vitest';
import {
  AgentRuntime,
  PrimaryAgent,
  ToolRegistry,
  createAgentState,
  createChatState,
  createRuntimeContext,
  createToolTransport,
  type LLMToolDefinition,
  type ToolRunResult,
} from '../index';
import { RecordingTools, createHost, createRecordingLLM, deferred, flush } from './support';

const echoTool: LLMToolDefinition = {
  name: 'echo',
  description: 'Echo a value',
  parameters: {
    type: 'object',
    properties: { value: { type: 'string' } },
    required: ['value'],
  },
};

function createRuntime(
  script: Parameters<typeof createRecordingLLM>[0]['script'],
  tools: RecordingTools | ReturnType<typeof createToolTransport>,
  options: { tools?: LLMToolDefinition[]; mode?: 'parallel' | 'serial' } = {},
) {
  const { llm } = createRecordingLLM({ script });
  const { host, published } = createHost({ llm, tools });
  const agent = new PrimaryAgent({
    tools: options.tools ?? [echoTool],
    ...(options.mode === undefined ? {} : { toolExecution: options.mode }),
  });
  return { runtime: new AgentRuntime(agent, host), llm, published };
}

describe('handleToolCallBatch', () => {
  it('runs multiple tool calls concurrently and keeps model order in the transcript', async () => {
    const gates = new Map<string, ReturnType<typeof deferred<ToolRunResult>>>();
    const started: string[] = [];
    const tools = new RecordingTools((call) => {
      started.push(call.id);
      const gate = deferred<ToolRunResult>();
      gates.set(call.id, gate);
      return gate.promise;
    });
    const { runtime, llm } = createRuntime(
      [
        {
          toolCalls: [
            { args: { value: 'a' }, id: 'c1', name: 'echo' },
            { args: { value: 'b' }, id: 'c2', name: 'echo' },
          ],
        },
        { text: 'Both done' },
      ],
      tools,
    );

    const running = runtime.run(createChatState({ input: 'Run both' }), createRuntimeContext());
    await flush();
    expect(started).toEqual(['c1', 'c2']);

    gates.get('c2')?.resolve({ output: 'second', error: false });
    await flush();
    gates.get('c1')?.resolve({ output: 'first', error: false });

    const result = await running;

    expect(result.stopReason).toBe('done');
    expect(result.state.toolCalls.map((call) => call.output)).toEqual(['first', 'second']);
    expect(result.state.messages.filter((message) => message.role === 'tool')).toEqual([
      {
        content: 'first',
        name: 'echo',
        role: 'tool',
        toolCallId: 'c1',
      },
      {
        content: 'second',
        name: 'echo',
        role: 'tool',
        toolCallId: 'c2',
      },
    ]);
    expect(
      result.events.filter((event) => event.type === 'task_start').map((event) => event.task),
    ).toEqual(['handle_model_call', 'handle_tool_call_batch', 'handle_model_call', 'finish']);
    expect(llm.requests).toHaveLength(2);
  });

  it('resolves blocked calls alongside allowed calls and reports them as errors', async () => {
    const tools = new RecordingTools();
    const { runtime } = createRuntime(
      [
        {
          toolCalls: [
            { args: {}, id: 'b1', name: 'echo' },
            { args: { value: 'ok' }, id: 'c1', name: 'echo' },
          ],
        },
        { text: 'Recovered' },
      ],
      tools,
    );

    const result = await runtime.run(
      createChatState({ input: 'Run mixed' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(tools.calls).toEqual([{ args: { value: 'ok' }, id: 'c1', name: 'echo' }]);
    expect(result.state.toolCalls.map((call) => call.id)).toEqual(['b1', 'c1']);
    expect(result.state.toolCalls[0]).toMatchObject({
      error: true,
      output: 'Error: tool "echo" requires arguments',
    });
    expect(
      result.events.some(
        (event) =>
          event.type === 'tool_blocked' &&
          event.callId === 'b1' &&
          event.reason === 'tool "echo" requires arguments',
      ),
    ).toBe(true);
  });
});

describe('tool retry policy and failure handling', () => {
  it('retries a failing tool until it succeeds and records the attempt count', async () => {
    let attempts = 0;
    const tools = new RecordingTools(async () => {
      attempts += 1;
      if (attempts < 3) throw new Error('flaky');
      return { output: 'recovered', error: false };
    });
    tools.retryPolicy = {
      maxAttempts: 3,
      waitForRetry: async () => undefined,
    };
    const { runtime } = createRuntime(
      [{ toolCalls: [{ args: { value: 'x' }, id: 'c1', name: 'echo' }] }, { text: 'Done' }],
      tools,
    );

    const result = await runtime.run(createChatState({ input: 'Run' }), createRuntimeContext());

    expect(result.stopReason).toBe('done');
    expect(tools.calls).toHaveLength(3);
    expect(result.state.toolCalls).toEqual([
      {
        args: { value: 'x' },
        attempts: 3,
        error: false,
        id: 'c1',
        name: 'echo',
        output: 'recovered',
      },
    ]);
    expect(result.events.filter((event) => event.type === 'tool_retry')).toEqual([
      { attempt: 2, callId: 'c1', maxAttempts: 3, name: 'echo', type: 'tool_retry' },
      { attempt: 3, callId: 'c1', maxAttempts: 3, name: 'echo', type: 'tool_retry' },
    ]);
  });

  it('turns an exhausted failure into a tool error the model can recover from', async () => {
    const tools = new RecordingTools(() => {
      throw new Error('still broken');
    });
    tools.retryPolicy = { maxAttempts: 2 };
    const { runtime, llm } = createRuntime(
      [{ toolCalls: [{ args: { value: 'x' }, id: 'c1', name: 'echo' }] }, { text: 'Recovered' }],
      tools,
    );

    const result = await runtime.run(createChatState({ input: 'Run' }), createRuntimeContext());

    expect(result.stopReason).toBe('done');
    expect(tools.calls).toHaveLength(2);
    expect(result.state.toolCalls[0]).toMatchObject({
      attempts: 2,
      error: true,
      output: 'Error: still broken',
    });
    expect(llm.requests).toHaveLength(2);
    expect(result.state.messages.find((message) => message.role === 'tool')).toMatchObject({
      content: 'Error: still broken',
      isError: true,
    });
  });

  it('does not retry non-retryable results and stops when shouldRetry declines', async () => {
    const tools = new RecordingTools(() => ({
      error: true,
      output: 'Error: denied',
      retryable: false,
    }));
    tools.retryPolicy = { maxAttempts: 3 };
    const { runtime } = createRuntime(
      [{ toolCalls: [{ args: { value: 'x' }, id: 'c1', name: 'echo' }] }, { text: 'Done' }],
      tools,
    );

    const result = await runtime.run(createChatState({ input: 'Run' }), createRuntimeContext());

    expect(result.stopReason).toBe('done');
    expect(tools.calls).toHaveLength(1);
    expect(result.state.toolCalls[0]).toMatchObject({
      error: true,
      output: 'Error: denied',
    });
    expect(result.events.some((event) => event.type === 'tool_retry')).toBe(false);
  });

  it('retries errors converted by createToolTransport', async () => {
    const registry = new ToolRegistry();
    let attempts = 0;
    registry.register({
      ...echoTool,
      execute: () => {
        attempts += 1;
        if (attempts < 2) throw new Error('registry glitch');
        return 'registry ok';
      },
    });
    const tools = createToolTransport(registry);
    tools.retryPolicy = { maxAttempts: 2 };
    const { runtime } = createRuntime(
      [{ toolCalls: [{ args: { value: 'x' }, id: 'c1', name: 'echo' }] }, { text: 'Done' }],
      tools,
    );

    const result = await runtime.run(createChatState({ input: 'Run' }), createRuntimeContext());

    expect(result.stopReason).toBe('done');
    expect(attempts).toBe(2);
    expect(result.state.toolCalls[0]).toMatchObject({
      attempts: 2,
      error: false,
      output: 'registry ok',
    });
  });
});

describe('async tool resume', () => {
  it('parks on a pending tool and resumes with the async result', async () => {
    const tools = new RecordingTools((call) =>
      call.id === 'c1'
        ? { error: false, output: '', status: 'pending' }
        : { error: false, output: `echo:${String(call.args.value ?? '')}` },
    );
    const { runtime, llm } = createRuntime(
      [{ toolCalls: [{ args: { value: 'run' }, id: 'c1', name: 'echo' }] }, { text: 'Async done' }],
      tools,
    );

    const paused = await runtime.run(
      createChatState({ input: 'Run async' }),
      createRuntimeContext(),
    );

    expect(paused.stopReason).toBe('parked');
    expect(paused.state.status).toBe('waiting_for_async_tool');
    expect(paused.state.pendingToolBatch).toEqual({
      pending: [{ args: { value: 'run' }, id: 'c1', name: 'echo' }],
      records: [],
    });
    expect(paused.state.messages.some((message) => message.role === 'tool')).toBe(false);
    expect(paused.events.find((event) => event.type === 'tool_pending')).toEqual({
      calls: [{ args: { value: 'run' }, id: 'c1', name: 'echo' }],
      type: 'tool_pending',
    });
    expect(llm.requests).toHaveLength(1);

    const resumed = await runtime.resumeAsyncTool(paused.state, [
      { id: 'c1', output: 'late result' },
    ]);

    expect(resumed.stopReason).toBe('done');
    expect(resumed.state.status).toBe('done');
    expect(resumed.state.pendingToolBatch).toBeUndefined();
    expect(resumed.state.toolCalls).toEqual([
      {
        args: { value: 'run' },
        error: false,
        id: 'c1',
        name: 'echo',
        output: 'late result',
      },
    ]);
    expect(resumed.events[0]).toEqual({ type: 'resumed' });
    expect(resumed.events.some((event) => event.type === 'tool_result')).toBe(true);
    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[1]?.messages.find((message) => message.role === 'tool')).toEqual({
      content: 'late result',
      name: 'echo',
      role: 'tool',
      toolCallId: 'c1',
    });
  });

  it('keeps a batch parked until every pending call resumes, then orders all results', async () => {
    const tools = new RecordingTools((call) => {
      if (call.id === 'c1') return { error: false, output: 'done1' };
      if (call.id === 'c2') return { error: false, output: '', status: 'pending' };
      return { error: false, output: '', status: 'pending' };
    });
    const { runtime, llm } = createRuntime(
      [
        {
          toolCalls: [
            { args: { value: '1' }, id: 'c1', name: 'echo' },
            { args: { value: '2' }, id: 'c2', name: 'echo' },
            { args: { value: '3' }, id: 'c3', name: 'echo' },
          ],
        },
        { text: 'All done' },
      ],
      tools,
    );

    const paused = await runtime.run(createChatState({ input: 'Run 3' }), createRuntimeContext());

    expect(paused.stopReason).toBe('parked');
    expect(paused.state.pendingToolBatch?.records.map((record) => record.id)).toEqual(['c1']);
    expect(paused.state.pendingToolBatch?.pending.map((call) => call.id)).toEqual(['c2', 'c3']);
    expect(paused.state.toolCalls).toHaveLength(0);

    const partial = await runtime.resumeAsyncTool(paused.state, [{ id: 'c3', output: 'done3' }]);

    expect(partial.stopReason).toBe('parked');
    expect(partial.state.status).toBe('waiting_for_async_tool');
    expect(partial.state.pendingToolBatch?.records.map((record) => record.id)).toEqual([
      'c1',
      'c3',
    ]);
    expect(partial.state.pendingToolBatch?.pending.map((call) => call.id)).toEqual(['c2']);

    const resumed = await runtime.resumeAsyncTool(partial.state, [
      { id: 'c2', output: 'done2', error: false },
    ]);

    expect(resumed.stopReason).toBe('done');
    expect(resumed.state.toolCalls.map((record) => record.output)).toEqual([
      'done1',
      'done2',
      'done3',
    ]);
    expect(
      resumed.state.messages
        .filter((message) => message.role === 'tool')
        .map((message) => message.toolCallId),
    ).toEqual(['c1', 'c2', 'c3']);
    expect(
      llm.requests[1]?.messages
        .filter((message) => message.role === 'tool')
        .map((message) => message.content),
    ).toEqual(['done1', 'done2', 'done3']);
  });

  it('rejects resuming async results for a state or tool call that is not pending', async () => {
    const tools = new RecordingTools(() => ({ error: false, output: '', status: 'pending' }));
    const { runtime } = createRuntime(
      [{ toolCalls: [{ args: { value: 'x' }, id: 'c1', name: 'echo' }] }],
      tools,
    );

    await expect(runtime.resumeAsyncTool(createAgentState(), [])).rejects.toThrow(
      'Cannot resume async tool with status "running"',
    );

    const paused = await runtime.run(createChatState({ input: 'Run' }), createRuntimeContext());
    await expect(
      runtime.resumeAsyncTool(paused.state, [{ id: 'missing', output: 'x' }]),
    ).rejects.toThrow('unknown pending tool call "missing"');
    await expect(runtime.resume(paused.state)).rejects.toThrow('use resumeAsyncTool');
  });

  it('resolves an async result error as an error tool record', async () => {
    const tools = new RecordingTools(() => ({ error: false, output: '', status: 'pending' }));
    const { runtime } = createRuntime(
      [{ toolCalls: [{ args: { value: 'x' }, id: 'c1', name: 'echo' }] }, { text: 'Recovered' }],
      tools,
    );
    const paused = await runtime.run(createChatState({ input: 'Run' }), createRuntimeContext());
    const resumed = await runtime.resumeAsyncTool(paused.state, [
      { error: true, id: 'c1', output: 'remote failure' },
    ]);

    expect(resumed.stopReason).toBe('done');
    expect(resumed.state.toolCalls[0]).toMatchObject({
      error: true,
      output: 'Error: remote failure',
    });
  });
});
