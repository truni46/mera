import {
  AIMessage,
  AIMessageChunk,
  HumanMessage,
  SystemMessage,
  ToolMessage,
  type BaseMessage,
} from '@langchain/core/messages';
import type { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { describe, expect, it } from 'vitest';
import { runAgent, streamAgent } from './graph';
import { ToolRegistry, type ToolDefinition } from './tools';
import type { AgentEvent } from './types';

/** A model that answers from a fixed script, one response per call. */
class ScriptedModel {
  readonly calls: BaseMessage[][] = [];
  private index = 0;

  constructor(private readonly script: AIMessage[]) {}

  bindTools(): this {
    return this;
  }

  async *stream(messages: BaseMessage[]): AsyncGenerator<AIMessageChunk> {
    this.calls.push(messages);
    const reply = this.script[Math.min(this.index, this.script.length - 1)] as AIMessage;
    this.index += 1;

    const text = typeof reply.content === 'string' ? reply.content : '';
    for (const character of text) yield new AIMessageChunk({ content: character });
    if (reply.tool_calls?.length) {
      yield new AIMessageChunk({ content: '', tool_calls: reply.tool_calls });
    }
  }
}

const echo: ToolDefinition = {
  name: 'echo',
  description: 'Echo the value',
  parameters: { type: 'object', properties: { value: { type: 'string' } }, required: ['value'] },
  execute: async (args) => `echo:${String(args.value)}`,
};

function registry(): ToolRegistry {
  const tools = new ToolRegistry();
  tools.register(echo);
  return tools;
}

const asModel = (model: ScriptedModel): BaseChatModel => model as unknown as BaseChatModel;

function toolCall(name: string, args: Record<string, unknown>, id = 'c1'): AIMessage {
  return new AIMessage({ content: '', tool_calls: [{ id, name, args, type: 'tool_call' }] });
}

describe('runAgent', () => {
  it('runs a tool round and answers from the tool result', async () => {
    const model = new ScriptedModel([toolCall('echo', { value: 'hi' }), new AIMessage('done')]);

    const result = await runAgent(
      asModel(model),
      { tools: ['echo'], registry: registry() },
      { input: 'go' },
    );

    expect(result.content).toBe('done');
    expect(result.steps).toBe(2);
    expect(result.toolCalls).toEqual([
      { id: 'c1', name: 'echo', args: { value: 'hi' }, output: 'echo:hi', error: false },
    ]);

    const secondCall = model.calls[1] ?? [];
    const toolMessage = secondCall.find((message) => message instanceof ToolMessage);
    expect(toolMessage?.tool_call_id).toBe('c1');
    expect(toolMessage?.content).toBe('echo:hi');
  });

  it('sends the instructions and the granted tool names as a system message', async () => {
    const model = new ScriptedModel([new AIMessage('ok')]);

    await runAgent(
      asModel(model),
      { instructions: 'Be brief.', tools: ['echo'], registry: registry() },
      { input: 'go' },
    );

    const first = model.calls[0] ?? [];
    expect(first[0]).toBeInstanceOf(SystemMessage);
    expect(String(first[0]?.content)).toContain('Be brief.');
    expect(String(first[0]?.content)).toContain('echo');
  });

  it('forwards the conversation history', async () => {
    const model = new ScriptedModel([new AIMessage('ok')]);

    await runAgent(
      asModel(model),
      { tools: [], registry: registry() },
      { input: 'go', history: [{ role: 'user', content: 'earlier' }] },
    );

    const first = model.calls[0] ?? [];
    expect(
      first.some((message) => message instanceof HumanMessage && message.content === 'earlier'),
    ).toBe(true);
  });

  it('fails a call to a tool the agent was not granted without aborting the run', async () => {
    const model = new ScriptedModel([toolCall('nope', {}), new AIMessage('recovered')]);

    const result = await runAgent(
      asModel(model),
      { tools: [], registry: registry() },
      { input: 'go' },
    );

    expect(result.content).toBe('recovered');
    expect(result.toolCalls[0]?.error).toBe(true);
    expect(result.toolCalls[0]?.output).toContain('unknown tool');
  });

  it('stops at the recursion limit instead of looping forever', async () => {
    const model = new ScriptedModel([toolCall('echo', { value: 'x' })]);

    await expect(
      runAgent(
        asModel(model),
        { tools: ['echo'], registry: registry(), recursionLimit: 3 },
        { input: 'go' },
      ),
    ).rejects.toThrow(/recursion/i);
  });
});

describe('streamAgent', () => {
  it('emits typed events for the tool round and the final answer', async () => {
    const model = new ScriptedModel([toolCall('echo', { value: 'hi' }), new AIMessage('done')]);

    const events: AgentEvent[] = [];
    for await (const event of streamAgent(
      asModel(model),
      { tools: ['echo'], registry: registry() },
      { input: 'go' },
    )) {
      events.push(event);
    }

    const text = events
      .filter((event): event is Extract<AgentEvent, { type: 'text' }> => event.type === 'text')
      .map((event) => event.text)
      .join('');
    expect(text).toBe('done');

    expect(events.some((event) => event.type === 'tool_call')).toBe(true);
    expect(events.some((event) => event.type === 'tool_result')).toBe(true);
    expect(events.filter((event) => event.type === 'step')).toHaveLength(2);

    const done = events.at(-1);
    expect(done?.type).toBe('done');
    if (done?.type === 'done') {
      expect(done.content).toBe('done');
      expect(done.steps).toBe(2);
      expect(done.toolCalls[0]?.output).toBe('echo:hi');
    }
  });
});
