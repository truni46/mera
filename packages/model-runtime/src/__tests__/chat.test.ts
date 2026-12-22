import { ProviderId } from '@mera/model-catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelRuntime } from '..';
import type { ChatStreamEvent } from '..';

const sse = (...chunks: unknown[]) =>
  `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`;

const createRuntime = () =>
  ModelRuntime.create({
    apiKey: 'test-key',
    baseUrl: 'https://api.test/v1/',
    provider: ProviderId.DeepSeek,
  });

const collect = async (events: AsyncIterable<ChatStreamEvent>) => {
  const collected: ChatStreamEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ModelRuntime.chat', () => {
  it('normalizes an OpenAI-compatible stream into typed events', async () => {
    const body = sse(
      { choices: [{ delta: { reasoning_content: 'think' } }] },
      { choices: [{ delta: { content: 'Hel' } }] },
      { choices: [{ delta: { content: 'lo' } }] },
      { choices: [{ delta: {}, finish_reason: 'stop' }] },
      { choices: [], usage: { completion_tokens: 2, prompt_tokens: 3, total_tokens: 5 } },
    );
    const fetchMock = vi.fn(async () => new Response(body, { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const events = await collect(
      await createRuntime().chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'deepseek-v4-flash',
      }),
    );

    expect(events.filter((event) => event.type === 'text').map((event) => event.data)).toEqual([
      'Hel',
      'lo',
    ]);
    expect(events[0]).toEqual({ data: 'think', type: 'reasoning' });
    expect(events.find((event) => event.type === 'stop')).toEqual({ data: 'stop', type: 'stop' });
    expect(events.find((event) => event.type === 'usage')).toEqual({
      data: { inputTokens: 3, outputTokens: 2, totalTokens: 5 },
      type: 'usage',
    });

    const [url, init] = fetchMock.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/chat/completions');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-key');

    const sent = JSON.parse(init.body as string);
    expect(sent).toMatchObject({
      messages: [{ content: 'hi', role: 'user' }],
      model: 'deepseek-v4-flash',
      stream: true,
      stream_options: { include_usage: true },
    });
  });

  it('normalizes the OpenRouter reasoning alias into reasoning events', async () => {
    const body = sse(
      { choices: [{ delta: { reasoning: 'plan' } }] },
      { choices: [{ delta: { content: 'ok' } }] },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );

    const events = await collect(
      await ModelRuntime.create({
        apiKey: 'test-key',
        baseUrl: 'https://openrouter.test/api/v1',
        provider: ProviderId.OpenRouter,
      }).chat({ messages: [{ content: 'hi', role: 'user' }], model: 'openrouter/model' }),
    );

    expect(events[0]).toEqual({ data: 'plan', type: 'reasoning' });
  });

  it('routes Gemini thought deltas into reasoning events', async () => {
    const body = sse(
      {
        choices: [
          {
            delta: {
              content: 'Check the calendar',
              extra_content: { google: { thought: true } },
            },
          },
        ],
      },
      {
        choices: [
          {
            delta: {
              content: ' then the attendees.',
              extra_content: { google: { thought: true } },
            },
          },
        ],
      },
      { choices: [{ delta: { content: '</thought>Here is the plan.' } }] },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );

    const events = await collect(
      await ModelRuntime.create({
        apiKey: 'test-key',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        provider: ProviderId.Google,
      }).chat({ messages: [{ content: 'hi', role: 'user' }], model: 'gemini-3.5-flash-lite' }),
    );

    expect(events).toEqual([
      { data: 'Check the calendar', type: 'reasoning' },
      { data: ' then the attendees.', type: 'reasoning' },
      { data: 'Here is the plan.', type: 'text' },
    ]);
  });

  it('strips inline thought tags from Gemini content', async () => {
    const body = sse({
      choices: [{ delta: { content: '<thought>Weigh options</thought>Final answer' } }],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );

    const events = await collect(
      await ModelRuntime.create({
        apiKey: 'test-key',
        baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
        provider: ProviderId.Google,
      }).chat({ messages: [{ content: 'hi', role: 'user' }], model: 'gemini-3.5-flash-lite' }),
    );

    expect(events).toEqual([
      { data: 'Weigh options', type: 'reasoning' },
      { data: 'Final answer', type: 'text' },
    ]);
  });

  it('preserves provider tool-call metadata from the stream', async () => {
    const body = sse({
      choices: [
        {
          delta: {
            tool_calls: [
              {
                extra_content: { google: { thought_signature: 'sig-1' } },
                function: { arguments: '{}', name: 'calculator' },
                id: 'call-1',
                index: 0,
                type: 'function',
              },
            ],
          },
          finish_reason: 'tool_calls',
        },
      ],
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );

    const events = await collect(
      await createRuntime().chat({ messages: [{ content: 'hi', role: 'user' }], model: 'm' }),
    );

    expect(events.find((event) => event.type === 'tool_calls')).toEqual({
      data: [
        {
          arguments: '{}',
          extraContent: { google: { thought_signature: 'sig-1' } },
          id: 'call-1',
          index: 0,
          name: 'calculator',
        },
      ],
      type: 'tool_calls',
    });
  });

  it('maps a rejected key to InvalidApiKey', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{"error":{"message":"bad key"}}', { status: 401 })),
    );

    await expect(
      createRuntime().chat({ messages: [{ content: 'hi', role: 'user' }], model: 'm' }),
    ).rejects.toMatchObject({ status: 401, type: 'InvalidApiKey' });
  });

  it('classifies a context overflow apart from a generic bad request', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response('{"error":{"code":"context_length_exceeded"}}', { status: 400 }),
      ),
    );

    await expect(
      createRuntime().chat({ messages: [{ content: 'hi', role: 'user' }], model: 'm' }),
    ).rejects.toMatchObject({ type: 'ContextWindowExceeded' });
  });

  it('runs lifecycle hooks around the call', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () => new Response(sse({ choices: [{ delta: { content: 'Hi' } }] }), { status: 200 }),
      ),
    );

    const seen: string[] = [];
    const runtime = ModelRuntime.create({
      baseUrl: 'https://api.test',
      hooks: {
        beforeRequest: (capability) => {
          seen.push(`before:${capability}`);
        },
        onFinish: (finish) => {
          seen.push(`finish:${finish.text}`);
        },
        onError: () => {
          seen.push('error');
        },
      },
      provider: ProviderId.OpenAI,
    });

    await collect(await runtime.chat({ messages: [{ content: 'hi', role: 'user' }], model: 'm' }));

    expect(seen).toEqual(['before:chat', 'finish:Hi']);
  });
});

describe('ModelRuntime capabilities', () => {
  it('rejects a capability the provider does not implement', async () => {
    const runtime = ModelRuntime.create({
      baseUrl: 'https://api.test',
      provider: ProviderId.OpenRouter,
    });

    await expect(runtime.generateImage({ model: 'm', prompt: 'p' })).rejects.toMatchObject({
      type: 'CapabilityNotSupported',
    });
    await expect(runtime.rerank({ documents: [], model: 'm', query: 'q' })).rejects.toMatchObject({
      type: 'CapabilityNotSupported',
    });
  });
});
