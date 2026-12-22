import { describe, expect, it } from 'vitest';
import {
  AgentRuntime,
  PrimaryAgent,
  ToolRegistry,
  createChatState,
  createRuntimeContext,
  createToolTransport,
  toLLMToolDefinitions,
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

const secondTool: LLMToolDefinition = {
  name: 'other',
  description: 'Another tool',
  parameters: {
    type: 'object',
    properties: { value: { type: 'string' } },
    required: ['value'],
  },
};

function createRuntime(
  script: Parameters<typeof createRecordingLLM>[0]['script'],
  options?: {
    tools?: LLMToolDefinition[];
    discoverableTools?: LLMToolDefinition[];
    requireApprovalFor?: string[];
    maxToolCalls?: number;
    maxRepeatedToolCalls?: number;
    toolExecution?: 'parallel' | 'serial';
    toolsTransport?: RecordingTools;
  },
) {
  const { llm } = createRecordingLLM({ script });
  const tools = options?.toolsTransport ?? new RecordingTools();
  const { host, published } = createHost({ llm, tools });
  const agent = new PrimaryAgent({
    ...(options?.tools === undefined ? {} : { tools: options.tools }),
    ...(options?.discoverableTools === undefined
      ? {}
      : { discoverableTools: options.discoverableTools }),
    ...(options?.requireApprovalFor === undefined
      ? {}
      : { requireApprovalFor: options.requireApprovalFor }),
    ...(options?.maxToolCalls === undefined ? {} : { maxToolCalls: options.maxToolCalls }),
    ...(options?.maxRepeatedToolCalls === undefined
      ? {}
      : { maxRepeatedToolCalls: options.maxRepeatedToolCalls }),
    ...(options?.toolExecution === undefined ? {} : { toolExecution: options.toolExecution }),
  });
  return {
    llm,
    published,
    runtime: new AgentRuntime(agent, host),
    tools,
  };
}

describe('PrimaryAgent guardrails', () => {
  it('blocks unknown tools and calls with missing required arguments', async () => {
    const tools = new RecordingTools();
    const { runtime } = createRuntime(
      [
        {
          toolCalls: [
            { args: {}, id: 'u1', name: 'missing' },
            { args: {}, id: 'e1', name: 'echo' },
          ],
        },
        { text: 'Recovered' },
      ],
      { tools: [echoTool], toolsTransport: tools },
    );

    const result = await runtime.run(
      createChatState({ input: 'Try invalid tools' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(tools.calls).toHaveLength(0);
    const toolMessages = result.state.messages.filter((message) => message.role === 'tool');
    expect(toolMessages).toHaveLength(2);
    expect(toolMessages[0]).toMatchObject({ isError: true, toolCallId: 'u1' });
    expect(toolMessages[0]?.content).toContain('unknown tool "missing"');
    expect(toolMessages[1]).toMatchObject({ isError: true, toolCallId: 'e1' });
    expect(toolMessages[1]?.content).toContain('requires arguments');
  });

  it('blocks repeated identical tool calls after the configured limit', async () => {
    const tools = new RecordingTools();
    const repeatedCall = { args: { value: 'same' }, id: 'r', name: 'echo' };
    const { runtime } = createRuntime(
      [
        { toolCalls: [repeatedCall] },
        { toolCalls: [repeatedCall] },
        { toolCalls: [repeatedCall] },
        { text: 'Stopped repeating' },
      ],
      { maxRepeatedToolCalls: 2, tools: [echoTool], toolsTransport: tools },
    );

    const result = await runtime.run(createChatState({ input: 'Repeat' }), createRuntimeContext());

    expect(result.stopReason).toBe('done');
    expect(tools.calls).toHaveLength(2);
    const toolMessages = result.state.messages.filter((message) => message.role === 'tool');
    expect(toolMessages).toHaveLength(3);
    expect(toolMessages.at(-1)).toMatchObject({ isError: true });
    expect(toolMessages.at(-1)?.content).toContain('repeated tool call blocked');
  });

  it('enforces the total tool call budget', async () => {
    const tools = new RecordingTools();
    const { runtime } = createRuntime(
      [
        { toolCalls: [{ args: { value: 'a' }, id: 'a1', name: 'echo' }] },
        { toolCalls: [{ args: { value: 'b' }, id: 'o1', name: 'other' }] },
        { text: 'Budget reached' },
      ],
      { maxToolCalls: 1, tools: [echoTool, secondTool], toolsTransport: tools },
    );

    const result = await runtime.run(
      createChatState({ input: 'Call tools' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(tools.calls).toHaveLength(1);
    const toolMessages = result.state.messages.filter((message) => message.role === 'tool');
    expect(toolMessages.at(-1)?.content).toContain('tool call budget exceeded');
  });

  it('runs tool calls serially when configured', async () => {
    let active = 0;
    let maxActive = 0;
    const tools = new RecordingTools(async (call) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return { output: `echo:${String(call.args.value)}`, error: false };
    });
    const { runtime } = createRuntime(
      [
        {
          toolCalls: [
            { args: { value: 'a' }, id: 'c1', name: 'echo' },
            { args: { value: 'b' }, id: 'c2', name: 'echo' },
          ],
        },
        { text: 'Done' },
      ],
      { tools: [echoTool], toolExecution: 'serial', toolsTransport: tools },
    );

    const result = await runtime.run(createChatState({ input: 'Run' }), createRuntimeContext());

    expect(result.stopReason).toBe('done');
    expect(maxActive).toBe(1);
    expect(result.state.toolCalls.map((call) => call.output)).toEqual(['echo:a', 'echo:b']);
  });

  it('finishes immediately when the time limit has already elapsed', async () => {
    const { llm, runtime } = createRuntime([{ text: 'Never' }]);

    const result = await runtime.run(
      createChatState({ input: 'Slow' }),
      createRuntimeContext({ startedAt: Date.now() - 5000, timeLimitMs: 1000 }),
    );

    expect(result.stopReason).toBe('done');
    expect(result.state.status).toBe('done');
    expect(llm.requests).toHaveLength(0);
    expect(result.events.find((event) => event.type === 'done')).toMatchObject({
      content: '',
      reason: 'time_limit',
      type: 'done',
    });
  });
});

describe('progressive tool discovery', () => {
  const discoverTool: LLMToolDefinition = {
    name: 'activate',
    description: 'Activate a hidden tool',
    parameters: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
  };

  it('hides discoverable tools until activated and validates dynamically', async () => {
    const tools = new RecordingTools((call, context) => {
      if (call.name === 'activate') {
        context.state.activatedTools = ['other'];
        return { output: 'Activated tools: other', error: false };
      }
      return { output: `echo:${String(call.args.value)}`, error: false };
    });
    const { llm, runtime } = createRuntime(
      [
        { toolCalls: [{ args: { value: 'early' }, id: 'h1', name: 'other' }] },
        { toolCalls: [{ args: { name: 'other' }, id: 'a1', name: 'activate' }] },
        { toolCalls: [{ args: { value: 'late' }, id: 'h2', name: 'other' }] },
        { text: 'Done' },
      ],
      { tools: [discoverTool], discoverableTools: [secondTool], toolsTransport: tools },
    );

    const result = await runtime.run(
      createChatState({ input: 'Discover' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    const initialTools = llm.requests[0]?.tools?.map((tool) => tool.name) ?? [];
    expect(initialTools).toEqual(['activate']);
    const finalTools = llm.requests.at(-1)?.tools?.map((tool) => tool.name) ?? [];
    expect(finalTools).toEqual(['activate', 'other']);
    expect(tools.calls.map((call) => call.name)).toEqual(['activate', 'other']);
    expect(result.state.activatedTools).toEqual(['other']);
    const toolMessages = result.state.messages.filter((message) => message.role === 'tool');
    expect(toolMessages[0]).toMatchObject({ isError: true });
    expect(toolMessages[0]?.content).toContain('unknown tool "other"');
    expect(result.state.toolCalls.map((call) => call.output)).toEqual([
      'Error: unknown tool "other"',
      'Activated tools: other',
      'echo:late',
    ]);
  });
});

describe('subagent as a tool', () => {
  it('runs a nested runtime through handleToolCall', async () => {
    const registry = new ToolRegistry();
    const subLlm = createRecordingLLM({ script: [{ text: 'sub answer' }] });
    const subRuntime = new AgentRuntime(new PrimaryAgent(), createHost({ llm: subLlm.llm }).host);
    registry.register({
      name: 'spawn_agent',
      description: 'Run a subagent',
      parameters: {
        type: 'object',
        properties: { task: { type: 'string' } },
        required: ['task'],
      },
      execute: async (args) => {
        const result = await subRuntime.run(
          createChatState({ input: String(args.task ?? '') }),
          createRuntimeContext(),
        );
        return result.state.messages
          .filter((message) => message.role === 'assistant')
          .map((message) => (typeof message.content === 'string' ? message.content : ''))
          .join('');
      },
    });

    const { llm } = createRecordingLLM({
      script: [
        { toolCalls: [{ args: { task: 'do it' }, id: 's1', name: 'spawn_agent' }] },
        { text: 'Parent done' },
      ],
    });
    const { host } = createHost({ llm, tools: createToolTransport(registry) });
    const runtime = new AgentRuntime(
      new PrimaryAgent({ tools: toLLMToolDefinitions(registry.list()) }),
      host,
    );

    const result = await runtime.run(
      createChatState({ input: 'Delegate' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(result.state.toolCalls[0]).toMatchObject({
      name: 'spawn_agent',
      output: 'sub answer',
      error: false,
    });
    expect(subLlm.llm.requests).toHaveLength(1);
  });
});
