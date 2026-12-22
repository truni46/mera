import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../services/aiProvider', () => ({
  modelRuntimeFor: vi.fn(),
  modelSupportsReasoning: vi.fn(),
}));

import type { Database } from '@mera/db';
import type { ChatPayload, ChatStreamEvent, ModelRuntime } from '@mera/model-runtime';
import * as aiProvider from '../../../services/aiProvider';
import { runAgent, streamAgent, type ServerAgentEvent } from '../agent';

const db = {} as Database;

function fakeRuntime(scripts: ChatStreamEvent[][]): {
  runtime: ModelRuntime;
  requests: ChatPayload[];
} {
  const requests: ChatPayload[] = [];
  let call = 0;
  const runtime = {
    chat: vi.fn(async (payload: ChatPayload) => {
      requests.push(payload);
      const events = scripts[call] ?? [];
      call += 1;
      return (async function* () {
        for (const event of events) yield event;
      })();
    }),
  } as unknown as ModelRuntime;
  return { runtime, requests };
}

function toolCallScript(): ChatStreamEvent[] {
  return [
    {
      type: 'tool_calls',
      data: [
        {
          index: 0,
          id: 'call-1',
          name: 'calculator',
          arguments: '{"input":"2+2"}',
        },
      ],
    },
    { type: 'stop', data: 'tool_calls' },
  ];
}

function answerScript(text: string): ChatStreamEvent[] {
  return [
    { type: 'text', data: text },
    { type: 'stop', data: 'stop' },
  ];
}

async function collect(events: AsyncGenerator<ServerAgentEvent>): Promise<ServerAgentEvent[]> {
  const out: ServerAgentEvent[] = [];
  for await (const event of events) out.push(event);
  return out;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(aiProvider.modelSupportsReasoning).mockResolvedValue(true);
});

describe('server agent runtime integration', () => {
  it('executes the built-in calculator tool and feeds the result back to the model', async () => {
    const { runtime, requests } = fakeRuntime([toolCallScript(), answerScript('The answer is 4.')]);
    vi.mocked(aiProvider.modelRuntimeFor).mockResolvedValue(runtime);

    const result = await runAgent(
      {
        db,
        userId: 'user-1',
        provider: 'openai',
        model: 'gpt-test',
        tools: ['calculator'],
      },
      { input: 'What is 2+2?' },
    );

    expect(result.content).toBe('The answer is 4.');
    expect(result.toolCalls).toEqual([
      expect.objectContaining({
        id: 'call-1',
        name: 'calculator',
        args: { input: '2+2' },
        output: '4',
        error: false,
      }),
    ]);
    expect(requests).toHaveLength(2);
    expect(requests[0]?.tools).toEqual([
      expect.objectContaining({ name: 'calculator' }),
    ]);
    expect(requests[1]?.messages).toContainEqual({
      role: 'tool',
      content: '4',
      toolCallId: 'call-1',
    });
  });

  it('round-trips provider tool-call metadata to the next model request', async () => {
    const script: ChatStreamEvent[] = [
      {
        type: 'tool_calls',
        data: [
          {
            arguments: '{"input":"2+2"}',
            extraContent: { google: { thought_signature: 'sig-1' } },
            id: 'call-1',
            index: 0,
            name: 'calculator',
          },
        ],
      },
      { type: 'stop', data: 'tool_calls' },
    ];
    const { runtime, requests } = fakeRuntime([script, answerScript('4')]);
    vi.mocked(aiProvider.modelRuntimeFor).mockResolvedValue(runtime);

    await runAgent(
      {
        db,
        userId: 'user-1',
        provider: 'google',
        model: 'models/gemini-3.5-flash-lite',
        tools: ['calculator'],
      },
      { input: '2+2' },
    );

    const assistant = requests[1]?.messages.find((message) => message.toolCalls?.length);
    expect(assistant?.toolCalls?.[0]?.extraContent).toEqual({
      google: { thought_signature: 'sig-1' },
    });
  });

  it('streams tool call, tool result, and final text events', async () => {
    const { runtime } = fakeRuntime([toolCallScript(), answerScript('4')]);
    vi.mocked(aiProvider.modelRuntimeFor).mockResolvedValue(runtime);

    const events = await collect(
      streamAgent(
        {
          db,
          userId: 'user-1',
          provider: 'openai',
          model: 'gpt-test',
          tools: ['calculator'],
        },
        { input: '2+2' },
      ),
    );

    const types = events.map((event) => event.type);
    expect(types).toContain('tool_call');
    expect(types).toContain('tool_result');
    expect(types).toContain('text');
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'tool_call',
        call: expect.objectContaining({ name: 'calculator' }),
      }),
    );
    expect(events).toContainEqual(
      expect.objectContaining({
        type: 'tool_result',
        call: expect.objectContaining({ name: 'calculator', output: '4', error: false }),
      }),
    );
    expect(events.find((event) => event.type === 'done')).toMatchObject({
      type: 'done',
      content: '4',
      toolCalls: [expect.objectContaining({ name: 'calculator', output: '4' })],
    });
  });

  it('keeps reasoning effort only when the model supports reasoning', async () => {
    const supported = fakeRuntime([answerScript('ok')]);
    vi.mocked(aiProvider.modelRuntimeFor).mockResolvedValue(supported.runtime);
    vi.mocked(aiProvider.modelSupportsReasoning).mockResolvedValue(true);
    await runAgent(
      {
        db,
        userId: 'user-1',
        provider: 'openai',
        model: 'gpt-test',
        modelParameters: { reasoningEffort: 'high' },
      },
      { input: 'think' },
    );
    expect(supported.requests[0]?.reasoningEffort).toBe('high');

    const unsupported = fakeRuntime([answerScript('ok')]);
    vi.mocked(aiProvider.modelRuntimeFor).mockResolvedValue(unsupported.runtime);
    vi.mocked(aiProvider.modelSupportsReasoning).mockResolvedValue(false);
    await runAgent(
      {
        db,
        userId: 'user-1',
        provider: 'openai',
        model: 'gpt-test',
        modelParameters: { reasoningEffort: 'high' },
      },
      { input: 'think' },
    );
    expect(unsupported.requests[0]?.reasoningEffort).toBeUndefined();
  });
});
