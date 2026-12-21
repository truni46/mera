import { describe, expect, it } from 'vitest';
import {
  HandoffRuntime,
  createChatState,
  createRuntimeContext,
  type HandoffAgentConfig,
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

describe('HandoffRuntime', () => {
  it('hands off the shared conversation and swaps the active agent prompt', async () => {
    const writer: HandoffAgentConfig = {
      id: 'writer',
      name: 'Writer',
      instructions: 'You write drafts.',
      tools: [echoTool],
    };
    const reviewer: HandoffAgentConfig = {
      id: 'reviewer',
      name: 'Reviewer',
      instructions: 'You review drafts.',
      description: 'Reviews content before publishing.',
    };
    const { llm } = createRecordingLLM({
      script: [
        {
          toolCalls: [
            { args: { reason: 'Needs review' }, id: 'h1', name: 'transfer_to_reviewer' },
            { args: { value: 'should skip' }, id: 'e1', name: 'echo' },
          ],
          usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 },
        },
        {
          text: 'Reviewer approved.',
          usage: { inputTokens: 20, outputTokens: 4, totalTokens: 24 },
        },
      ],
    });
    const tools = new RecordingTools();
    const { host, published } = createHost({ llm, tools });
    const runtime = new HandoffRuntime({
      host,
      agents: [writer, reviewer],
      maxSteps: 10,
    });

    const result = await runtime.run(
      createChatState({ input: 'Review this', origin: { agentId: 'writer' } }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(result.finalAgentId).toBe('reviewer');
    expect(result.handoffs).toEqual([{ from: 'writer', to: 'reviewer', reason: 'Needs review' }]);
    expect(result.steps).toBe(4);
    expect(result.state.origin).toMatchObject({ agentId: 'reviewer', agentName: 'Reviewer' });
    expect(result.state.usage).toMatchObject({
      requests: 2,
      inputTokens: 30,
      outputTokens: 9,
      totalTokens: 39,
    });
    expect(result.state.toolCalls).toEqual([
      expect.objectContaining({
        id: 'h1',
        name: 'transfer_to_reviewer',
        output: 'Conversation handed off to "reviewer".',
        error: false,
      }),
      expect.objectContaining({
        id: 'e1',
        name: 'echo',
        output: 'Error: skipped because the conversation was handed off to "reviewer"',
        error: true,
      }),
    ]);
    expect(tools.calls).toHaveLength(0);
    expect(result.events.filter((event) => event.type === 'handoff')).toEqual([
      { type: 'handoff', from: 'writer', to: 'reviewer', reason: 'Needs review' },
    ]);
    expect(result.events.filter((event) => event.type === 'done')).toEqual([
      expect.objectContaining({ content: 'Reviewer approved.' }),
    ]);
    expect(published).toEqual(result.events);

    expect(llm.requests).toHaveLength(2);
    expect(llm.requests[0]?.messages[0]).toEqual({
      role: 'system',
      content: expect.stringContaining('You write drafts.'),
    });
    expect(llm.requests[0]?.tools?.map((tool) => tool.name)).toEqual([
      'echo',
      'transfer_to_reviewer',
    ]);

    const second = llm.requests[1];
    expect(second?.messages[0]).toEqual({
      role: 'system',
      content: expect.stringContaining('You review drafts.'),
    });
    expect(second?.tools?.map((tool) => tool.name)).toEqual(['transfer_to_writer']);
    expect(second?.messages).toContainEqual({
      role: 'tool',
      content: 'Conversation handed off to "reviewer".',
      name: 'transfer_to_reviewer',
      toolCallId: 'h1',
    });
    expect(second?.messages).toContainEqual({
      role: 'tool',
      content: 'Error: skipped because the conversation was handed off to "reviewer"',
      name: 'echo',
      toolCallId: 'e1',
      isError: true,
    });
  });

  it('withholds handoff tools once the handoff limit is reached', async () => {
    const writer: HandoffAgentConfig = { id: 'writer', instructions: 'You write.' };
    const reviewer: HandoffAgentConfig = { id: 'reviewer', instructions: 'You review.' };
    const editor: HandoffAgentConfig = { id: 'editor', instructions: 'You edit.' };
    const { llm } = createRecordingLLM({
      script: [
        {
          toolCalls: [{ args: { reason: 'Better fit' }, id: 'h1', name: 'transfer_to_reviewer' }],
        },
        {
          toolCalls: [{ args: {}, id: 'x1', name: 'transfer_to_editor' }],
        },
        { text: 'Reviewer done' },
      ],
    });
    const { host } = createHost({ llm });
    const runtime = new HandoffRuntime({
      host,
      agents: [writer, reviewer, editor],
      maxHandoffs: 1,
      maxSteps: 10,
    });

    const result = await runtime.run(
      createChatState({ input: 'Handle this' }),
      createRuntimeContext(),
    );

    expect(result.stopReason).toBe('done');
    expect(result.finalAgentId).toBe('reviewer');
    expect(result.handoffs).toEqual([{ from: 'writer', to: 'reviewer', reason: 'Better fit' }]);
    expect(result.state.toolCalls[1]).toMatchObject({
      id: 'x1',
      name: 'transfer_to_editor',
      output: 'Error: unknown tool "transfer_to_editor"',
      error: true,
    });
    expect(llm.requests).toHaveLength(3);
    expect(llm.requests[0]?.tools?.map((tool) => tool.name)).toEqual([
      'transfer_to_reviewer',
      'transfer_to_editor',
    ]);
    expect(llm.requests[1]?.tools).toBeUndefined();
    expect(llm.requests[2]?.tools).toBeUndefined();
  });

  it('validates agents, start agent and reserved tool names', () => {
    const { llm } = createRecordingLLM({ script: [] });
    const { host } = createHost({ llm });
    const reservedTool: LLMToolDefinition = {
      name: 'transfer_to_b',
      description: 'Conflicts with handoff tool',
      parameters: { type: 'object', properties: {} },
    };

    expect(() => new HandoffRuntime({ host, agents: [] })).toThrow(
      'HandoffRuntime requires at least one agent',
    );
    expect(
      () =>
        new HandoffRuntime({
          host,
          agents: [{ id: 'a' }, { id: 'a' }],
        }),
    ).toThrow('Duplicate handoff agent id "a"');
    expect(
      () =>
        new HandoffRuntime({
          host,
          agents: [{ id: 'a' }],
          startAgentId: 'missing',
        }),
    ).toThrow('Unknown handoff agent "missing"');
    expect(
      () =>
        new HandoffRuntime({
          host,
          agents: [{ id: 'a', tools: [reservedTool] }, { id: 'b' }],
        }),
    ).toThrow('Agent "a" already defines tool "transfer_to_b"');
  });
});
