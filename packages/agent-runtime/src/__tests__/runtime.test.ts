import { describe, expect, it } from 'vitest';
import {
  AgentRuntime,
  PrimaryAgent,
  createAgentState,
  createChatState,
  createRuntimeContext,
  getToolCalls,
  lastAssistantMessage,
  textFromMessage,
  type Agent,
  type LLMStreamEvent,
  type LLMToolDefinition,
  type ToolCall,
} from '../index';
import { RecordingTools, createHost, createRecordingLLM, deferred } from './support';

const echoTool: LLMToolDefinition = {
  name: 'echo',
  description: 'Echo a value',
  parameters: {
    type: 'object',
    properties: { value: { type: 'string' } },
    required: ['value'],
  },
};

describe('AgentRuntime', () => {
  it('runs a turn to completion and aggregates usage, cost and events', async () => {
    const { llm, traces } = createRecordingLLM({
      script: [
        {
          finishReason: 'stop',
          reasoning: 'thinking',
          text: 'Hello back',
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        },
      ],
      trace: true,
    });
    const { host, published } = createHost({ llm });
    const agent = new PrimaryAgent({
      modelConfig: { model: 'gpt-x', provider: 'openai' },
      calculateCost: (usage) => (usage.totalTokens ?? 0) * 0.001,
    });
    const runtime = new AgentRuntime(agent, host);
    const state = createChatState({
      history: [
        { role: 'user', content: 'older' },
        { role: 'assistant', content: 'old reply' },
      ],
      input: 'Hi',
      instructions: 'Be helpful.',
    });

    const result = await runtime.run(state, createRuntimeContext({ maxSteps: 5 }));

    expect(result.stopReason).toBe('done');
    expect(result.state.status).toBe('done');
    expect(result.state.messages.map((message) => message.role)).toEqual([
      'system',
      'user',
      'assistant',
      'user',
      'assistant',
    ]);
    expect(result.state.usage).toEqual({
      cachedInputTokens: 0,
      inputTokens: 10,
      outputTokens: 5,
      reasoningTokens: 0,
      requests: 1,
      totalTokens: 15,
    });
    expect(result.state.cost).toBeCloseTo(0.015);
    expect(result.state.createdAt).toBe(state.createdAt);
    expect(result.state.lastModified).toBeGreaterThanOrEqual(state.lastModified);
    expect(result.steps).toBe(2);

    const request = llm.requests[0];
    expect(request?.model).toBe('gpt-x');
    expect(request?.provider).toBe('openai');
    expect(request?.messages[0]).toEqual({ role: 'system', content: 'Be helpful.' });
    expect(request?.messages.at(-1)).toEqual({ role: 'user', content: 'Hi' });

    const last = lastAssistantMessage(result.state.messages);
    expect(textFromMessage(last)).toBe('Hello back');

    expect(result.events.map((event) => event.type)).toEqual([
      'init',
      'step',
      'task_start',
      'llm_start',
      'reasoning',
      'text',
      'llm_result',
      'task_end',
      'step',
      'task_start',
      'done',
      'task_end',
    ]);
    expect(result.events.find((event) => event.type === 'done')).toMatchObject({
      type: 'done',
      content: 'Hello back',
      steps: 2,
    });
    expect(published).toEqual(result.events);

    expect(traces).toHaveLength(1);
    expect(traces[0]).toMatchObject({
      closed: 1,
      firstChunk: 1,
      runs: 1,
      input: {
        conversationId: 'conv-1',
        model: 'gpt-x',
        operationId: 'op-1',
        provider: 'openai',
        stepIndex: 1,
      },
    });
    expect(traces[0]?.results).toEqual([
      {
        finishReason: 'stop',
        toolCallCount: 0,
        usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
      },
    ]);
  });

  it('returns the next context from a single step', async () => {
    const { llm } = createRecordingLLM({ script: [{ text: 'Hello' }] });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);

    const result = await runtime.step(createChatState({ input: 'Hi' }), createRuntimeContext());

    expect(result.state.stepCount).toBe(1);
    expect(result.state.status).toBe('running');
    expect(result.nextContext?.task).toEqual({ type: 'finish' });
    expect(result.nextContext?.previous).toMatchObject({ type: 'model_call' });
    expect(result.events.map((event) => event.type)).toEqual([
      'init',
      'step',
      'task_start',
      'llm_start',
      'text',
      'llm_result',
      'task_end',
    ]);
  });

  it('executes one tool call and feeds the result back to the model', async () => {
    const { llm } = createRecordingLLM({
      script: [
        { toolCalls: [{ args: { value: 'hi' }, id: 'c1', name: 'echo' }] },
        { text: 'Answer: echo:hi' },
      ],
    });
    const tools = new RecordingTools();
    const { host } = createHost({ llm, tools });
    const runtime = new AgentRuntime(new PrimaryAgent({ tools: [echoTool] }), host);

    const result = await runtime.run(
      createChatState({ input: 'Run echo', instructions: 'Be helpful.', tools: [echoTool] }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(tools.calls).toEqual([{ args: { value: 'hi' }, id: 'c1', name: 'echo' }]);
    expect(result.state.toolCalls).toEqual([
      { args: { value: 'hi' }, error: false, id: 'c1', name: 'echo', output: 'echo:hi' },
    ]);
    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[0]?.tools).toEqual([echoTool]);
    expect(llm.requests[0]?.messages[0]?.content).toContain('You can use these tools');

    const secondMessages = llm.requests[1]?.messages ?? [];
    const assistant = lastAssistantMessage(secondMessages);
    expect(getToolCalls(assistant)).toEqual([{ args: { value: 'hi' }, id: 'c1', name: 'echo' }]);
    expect(secondMessages.find((message) => message.role === 'tool')).toEqual({
      content: 'echo:hi',
      name: 'echo',
      role: 'tool',
      toolCallId: 'c1',
    });

    expect(
      result.events.filter((event) => event.type === 'task_start').map((event) => event.task),
    ).toEqual(['handle_model_call', 'handle_tool_call', 'handle_model_call', 'finish']);
  });

  it('runs multiple tool calls as a batch in model order', async () => {
    const { llm } = createRecordingLLM({
      script: [
        {
          toolCalls: [
            { args: { value: 'a' }, id: 'c1', name: 'echo' },
            { args: { value: 'b' }, id: 'c2', name: 'echo' },
          ],
        },
        { text: 'Both done' },
      ],
    });
    const tools = new RecordingTools();
    const { host } = createHost({ llm, tools });
    const runtime = new AgentRuntime(new PrimaryAgent({ tools: [echoTool] }), host);

    const result = await runtime.run(
      createChatState({ input: 'Run both' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(tools.calls).toHaveLength(2);
    expect(result.state.toolCalls.map((call) => call.id)).toEqual(['c1', 'c2']);
    expect(llm.requests[1]?.messages.filter((message) => message.role === 'tool')).toHaveLength(2);

    const toolEvents = result.events.filter(
      (event) => event.type === 'tool_call' || event.type === 'tool_result',
    );
    expect(toolEvents.map((event) => event.type)).toEqual([
      'tool_call',
      'tool_call',
      'tool_result',
      'tool_result',
    ]);
  });

  it('stops at maxSteps before running another step', async () => {
    const { llm } = createRecordingLLM({ script: [{ text: 'Needs another step' }] });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);

    const result = await runtime.run(
      createChatState({ input: 'Hi' }),
      createRuntimeContext({ maxSteps: 1 }),
    );

    expect(result.stopReason).toBe('max_steps');
    expect(result.state.status).toBe('running');
    expect(result.state.stepCount).toBe(1);
    expect(llm.requests).toHaveLength(1);
    expect(result.events.some((event) => event.type === 'done')).toBe(false);
  });

  it('stops when the accumulated cost reaches the cost limit', async () => {
    const { llm } = createRecordingLLM({
      script: [{ text: 'Expensive', usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }],
    });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent({ calculateCost: () => 1 }), host, {
      costLimit: 0.5,
    });

    const result = await runtime.run(createChatState({ input: 'Hi' }), createRuntimeContext());

    expect(result.stopReason).toBe('cost_limit');
    expect(result.state.cost).toBe(1);
    expect(result.events.some((event) => event.type === 'done')).toBe(false);
  });

  it('interrupts an active run and records the reason', async () => {
    const started = deferred<void>();
    const gate = deferred<void>();
    const llm = {
      async *stream(): AsyncIterable<LLMStreamEvent> {
        started.resolve();
        await gate.promise;
        yield { type: 'text', data: 'late' };
        yield { type: 'stop', data: 'stop' };
      },
    };
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);

    const running = runtime.run(createChatState({ input: 'Hi' }), createRuntimeContext());
    await started.promise;
    runtime.interrupt('stop');
    gate.resolve();

    const result = await running;
    expect(result.stopReason).toBe('interrupted');
    expect(result.state.status).toBe('interrupted');
    expect(result.state.interruptReason).toBe('stop');
    expect(
      result.events.some((event) => event.type === 'interrupted' && event.reason === 'stop'),
    ).toBe(true);
  });

  it('parks for human approval and executes the approved tools on resume', async () => {
    const tools = new RecordingTools();
    const { llm } = createRecordingLLM({
      script: [
        { toolCalls: [{ args: { value: 'go' }, id: 'a1', name: 'echo' }] },
        { text: 'Approved result' },
      ],
    });
    const { host } = createHost({ llm, tools });
    const runtime = new AgentRuntime(
      new PrimaryAgent({ requireApprovalFor: ['echo'], tools: [echoTool] }),
      host,
    );

    const paused = await runtime.run(createChatState({ input: 'Do it' }), createRuntimeContext());

    expect(paused.stopReason).toBe('parked');
    expect(paused.state.status).toBe('waiting_for_human');
    expect(paused.state.pendingHumanRequest).toMatchObject({ kind: 'approve' });
    expect(paused.state.pendingToolsCalling).toHaveLength(1);
    expect(paused.events.some((event) => event.type === 'human_approve_required')).toBe(true);
    expect(tools.calls).toHaveLength(0);

    const resumed = await runtime.resume(paused.state, { kind: 'approve', approved: true });

    expect(resumed.stopReason).toBe('done');
    expect(resumed.events[0]).toEqual({ type: 'resumed' });
    expect(tools.calls).toHaveLength(1);
    expect(resumed.state.status).toBe('done');
    expect(resumed.state.pendingHumanRequest).toBeUndefined();
    expect(resumed.state.pendingToolsCalling).toBeUndefined();
  });

  it('resolves rejected tools as errors and lets the model continue', async () => {
    const tools = new RecordingTools();
    const { llm } = createRecordingLLM({
      script: [
        { toolCalls: [{ args: { value: 'go' }, id: 'a1', name: 'echo' }] },
        { text: 'Rejected result' },
      ],
    });
    const { host } = createHost({ llm, tools });
    const runtime = new AgentRuntime(
      new PrimaryAgent({ requireApprovalFor: ['echo'], tools: [echoTool] }),
      host,
    );

    const paused = await runtime.run(createChatState({ input: 'Do it' }), createRuntimeContext());
    const resumed = await runtime.resume(paused.state, {
      kind: 'approve',
      approved: false,
      reason: 'no thanks',
    });

    expect(resumed.stopReason).toBe('done');
    expect(tools.calls).toHaveLength(0);
    expect(resumed.state.toolCalls).toHaveLength(1);
    expect(resumed.state.toolCalls[0]).toMatchObject({ error: true, output: 'Error: no thanks' });
  });

  it('parks for a human prompt and appends the reply before the next model call', async () => {
    const { llm } = createRecordingLLM({ script: [{ text: 'Hello Mera' }] });
    const { host } = createHost({ llm });
    const agent: Agent = {
      name: 'AskAgent',
      next: ({ previous }) => {
        if (previous === undefined) return { type: 'request_prompt', prompt: 'Your name?' };
        if (previous.type === 'model_call') return { type: 'finish' };
        return { type: 'handle_model_call' };
      },
    };
    const runtime = new AgentRuntime(agent, host);

    const paused = await runtime.run(createChatState({ input: 'Start' }), createRuntimeContext());

    expect(paused.stopReason).toBe('parked');
    expect(paused.state.status).toBe('waiting_for_human');
    expect(paused.state.pendingHumanRequest).toEqual({ kind: 'prompt', prompt: 'Your name?' });
    expect(paused.events.some((event) => event.type === 'human_prompt_required')).toBe(true);

    const resumed = await runtime.resume(paused.state, { kind: 'prompt', value: 'Mera' });

    expect(resumed.stopReason).toBe('done');
    expect(resumed.state.status).toBe('done');
    expect(resumed.state.pendingHumanRequest).toBeUndefined();
    expect(llm.requests[0]?.messages.at(-1)).toEqual({ content: 'Mera', role: 'user' });
  });

  it('parks for a human select and resumes with the chosen option', async () => {
    const { llm } = createRecordingLLM({ script: [] });
    const { host } = createHost({ llm });
    const agent: Agent = {
      name: 'SelectAgent',
      next: ({ previous }) =>
        previous === undefined
          ? { type: 'request_select', prompt: 'Pick a color', options: ['red', 'blue'] }
          : { type: 'finish' },
    };
    const runtime = new AgentRuntime(agent, host);

    const paused = await runtime.run(createChatState({ input: 'Choose' }), createRuntimeContext());

    expect(paused.stopReason).toBe('parked');
    expect(paused.state.pendingHumanRequest).toEqual({
      kind: 'select',
      options: ['red', 'blue'],
      prompt: 'Pick a color',
    });
    expect(paused.events.some((event) => event.type === 'human_select_required')).toBe(true);

    const resumed = await runtime.resume(paused.state, { kind: 'select', value: 'blue' });
    expect(resumed.stopReason).toBe('done');
    expect(resumed.state.messages.at(-1)).toEqual({ role: 'user', content: 'blue' });
  });

  it('finishes a turn explicitly', async () => {
    const { llm } = createRecordingLLM({ script: [] });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);

    const result = await runtime.finish(createChatState({ input: 'Hi' }), 'Bye', 'manual');

    expect(result.state.status).toBe('done');
    expect(result.nextContext).toBeUndefined();
    expect(result.events.find((event) => event.type === 'done')).toMatchObject({
      type: 'done',
      content: 'Bye',
      reason: 'manual',
    });
  });

  it('requests approval through the runtime API', async () => {
    const { llm } = createRecordingLLM({ script: [] });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);
    const calls: ToolCall[] = [{ id: 'c1', name: 'echo', args: { value: 'x' } }];

    const result = await runtime.requestApproval(
      createChatState({ input: 'Hi' }),
      calls,
      'needs approval',
    );

    expect(result.state.status).toBe('waiting_for_human');
    expect(result.state.pendingHumanRequest).toMatchObject({
      kind: 'approve',
      reason: 'needs approval',
    });
    expect(result.events.some((event) => event.type === 'human_approve_required')).toBe(true);
  });

  it('surfaces executor errors as an error stop with accumulated progress', async () => {
    const { llm } = createRecordingLLM({ script: [new Error('boom')] });
    const { host, published } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);

    const result = await runtime.run(createChatState({ input: 'Hi' }), createRuntimeContext());

    expect(result.stopReason).toBe('error');
    expect(result.error).toBeInstanceOf(Error);
    expect(result.state.status).toBe('error');
    expect(result.events.map((event) => event.type)).toEqual([
      'init',
      'step',
      'task_start',
      'llm_start',
      'error',
    ]);
    expect(result.events.at(-1)).toMatchObject({ message: 'boom', type: 'error' });
    expect(published).toEqual(result.events);
  });

  it('returns interrupted when the signal is already aborted', async () => {
    const { llm } = createRecordingLLM({ script: [{ text: 'Never' }] });
    const { host, published } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);
    const controller = new AbortController();
    controller.abort();

    const result = await runtime.run(
      createChatState({ input: 'Hi' }),
      createRuntimeContext({ signal: controller.signal }),
    );

    expect(result.stopReason).toBe('interrupted');
    expect(result.state.status).toBe('interrupted');
    expect(llm.requests).toHaveLength(0);
    expect(result.events).toEqual([{ reason: 'aborted', type: 'interrupted' }]);
    expect(published).toEqual(result.events);
  });

  it('resumes an interrupted turn and lets the agent finish it', async () => {
    const { llm } = createRecordingLLM({ script: [] });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);
    const controller = new AbortController();
    controller.abort();

    const paused = await runtime.run(
      createChatState({ input: 'Hi' }),
      createRuntimeContext({ signal: controller.signal }),
    );
    const resumed = await runtime.resume(paused.state);

    expect(resumed.stopReason).toBe('done');
    expect(resumed.events[0]).toEqual({ type: 'resumed' });
    expect(resumed.state.status).toBe('done');
  });

  it('rejects resuming a state that is not parked or interrupted', async () => {
    const { llm } = createRecordingLLM({ script: [] });
    const { host } = createHost({ llm });
    const runtime = new AgentRuntime(new PrimaryAgent(), host);

    await expect(runtime.resume(createAgentState())).rejects.toThrow(
      'Cannot resume state with status "running"',
    );
  });
});
