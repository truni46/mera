import { ProviderId } from '@mera/model-catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpenAICompatibleRuntime, ModelRuntime } from '..';
import type { ChatStreamEvent } from '..';

const sse = (...chunks: unknown[]) =>
  `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`;

const collect = async (events: AsyncIterable<ChatStreamEvent>) => {
  const collected: ChatStreamEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
};

const lastBody = (fetchMock: ReturnType<typeof vi.fn>) => {
  const [, init] = fetchMock.mock.calls.at(-1)! as unknown as [string, RequestInit];
  return { body: JSON.parse(init.body as string) as Record<string, unknown>, init };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const runtimeFor = (provider: ProviderId, baseUrl = 'https://api.test/v1') =>
  ModelRuntime.create({ apiKey: 'test-key', baseUrl, provider });

describe('OpenAI payload normalization', () => {
  it('maps neutral fields to the OpenAI wire body', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor(ProviderId.OpenAI).chat(
        {
          frequencyPenalty: 0.5,
          maxTokens: 128,
          messages: [{ content: 'hi', role: 'user' }],
          model: 'gpt-test',
          presencePenalty: 0.1,
          reasoningEffort: 'high',
          responseFormat: {
            jsonSchema: { name: 'answer', schema: { type: 'object' } },
            type: 'json_schema',
          },
          temperature: 0.2,
          toolChoice: { function: { name: 'lookup' }, type: 'function' },
          tools: [{ name: 'lookup', parameters: { type: 'object' } }],
          topP: 0.9,
        },
        { user: 'hashed-user' },
      ),
    );

    const { body } = lastBody(fetchMock);
    expect(body).toMatchObject({
      frequency_penalty: 0.5,
      max_tokens: 128,
      presence_penalty: 0.1,
      reasoning_effort: 'high',
      response_format: {
        json_schema: { name: 'answer', schema: { type: 'object' } },
        type: 'json_schema',
      },
      tool_choice: { function: { name: 'lookup' }, type: 'function' },
      top_p: 0.9,
      user: 'hashed-user',
    });
  });

  it('omits reasoning_effort when reasoning is explicitly off', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor(ProviderId.OpenAI).chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'gpt-5',
        reasoningEffort: 'none',
      }),
    );

    expect(lastBody(fetchMock).body.reasoning_effort).toBeUndefined();
  });

  it('echoes tool call provider metadata back on the next turn', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor(ProviderId.OpenAI).chat({
        messages: [
          {
            content: '',
            role: 'assistant',
            toolCalls: [
              {
                arguments: '{}',
                extraContent: { google: { thought_signature: 'sig-1' } },
                id: 'call-1',
                name: 'calculator',
              },
            ],
          },
          { content: '4', role: 'tool', toolCallId: 'call-1' },
        ],
        model: 'm',
      }),
    );

    const { body } = lastBody(fetchMock);
    const messages = body.messages as {
      role: string;
      tool_calls?: { extra_content?: Record<string, unknown> }[];
    }[];
    expect(messages[0]?.tool_calls?.[0]?.extra_content).toEqual({
      google: { thought_signature: 'sig-1' },
    });
  });

  it('drops transport fields the factory opts out of', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const factory = createOpenAICompatibleRuntime({
      chatCompletion: { excludeUsage: true, noUserId: true },
      provider: ProviderId.OpenAI,
    });
    const runtime = new ModelRuntime(factory({ apiKey: 'k', baseUrl: 'https://api.test' }));

    await collect(
      await runtime.chat(
        { messages: [{ content: 'hi', role: 'user' }], model: 'm' },
        { user: 'should-not-leak' },
      ),
    );

    const { body } = lastBody(fetchMock);
    expect(body.stream_options).toBeUndefined();
    expect(body.user).toBeUndefined();
  });
});

describe('OpenRouter payload normalization', () => {
  it('moves reasoning controls under `reasoning` and adds attribution', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const runtime = runtimeFor(ProviderId.OpenRouter, 'https://openrouter.test/api/v1');
    await collect(
      await runtime.chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'openrouter/model',
        reasoningEffort: 'low',
      }),
    );

    const { body, init } = lastBody(fetchMock);
    expect(body.reasoning).toEqual({ effort: 'low' });
    expect(body.reasoning_effort).toBeUndefined();
    expect((init.headers as Record<string, string>)['X-OpenRouter-Title']).toBe('Mera');
  });

  it('prefers an explicit thinking budget over effort', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor(ProviderId.OpenRouter, 'https://openrouter.test/api/v1').chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'openrouter/model',
        reasoningEffort: 'high',
        thinkingBudget: 2048,
      }),
    );

    const { body } = lastBody(fetchMock);
    expect(body.reasoning).toEqual({ max_tokens: 2048 });
  });

  it('passes an explicit off through as effort none', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor(ProviderId.OpenRouter, 'https://openrouter.test/api/v1').chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'openrouter/model',
        reasoningEffort: 'none',
      }),
    );

    expect(lastBody(fetchMock).body.reasoning).toEqual({ effort: 'none' });
  });
});

describe('DeepSeek payload normalization', () => {
  it('maps effort to DeepSeek levels and enables thinking', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor(ProviderId.DeepSeek, 'https://api.deepseek.com/v1').chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'deepseek-flash',
        reasoningEffort: 'medium',
      }),
    );

    const { body } = lastBody(fetchMock);
    expect(body.reasoning_effort).toBe('high');
    expect(body.thinking).toEqual({ type: 'enabled' });
  });

  it('disables thinking when effort is none', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor(ProviderId.DeepSeek, 'https://api.deepseek.com/v1').chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'deepseek-flash',
        reasoningEffort: 'none',
      }),
    );

    const { body } = lastBody(fetchMock);
    expect(body.reasoning_effort).toBeUndefined();
    expect(body.thinking).toEqual({ type: 'disabled' });
  });
});

describe('Google payload normalization', () => {
  const googleRuntime = () =>
    runtimeFor(ProviderId.Google, 'https://generativelanguage.googleapis.com/v1beta/openai');

  const mockFetch = () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  };

  it('maps effort to thinking_level and requests thoughts on Gemini 3+', async () => {
    const fetchMock = mockFetch();

    await collect(
      await googleRuntime().chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'gemini-3.5-flash-lite',
        reasoningEffort: 'high',
      }),
    );

    const { body } = lastBody(fetchMock);
    expect(body.reasoning_effort).toBeUndefined();
    expect(body.extra_body).toEqual({
      google: {
        thinking_config: { include_thoughts: true, thinking_level: 'high' },
      },
    });
  });

  it('maps effort to thinking_budget and requests thoughts on Gemini 2.5', async () => {
    const fetchMock = mockFetch();

    await collect(
      await googleRuntime().chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'gemini-2.5-flash',
        reasoningEffort: 'medium',
      }),
    );

    const { body } = lastBody(fetchMock);
    expect(body.reasoning_effort).toBeUndefined();
    expect(body.extra_body).toEqual({
      google: {
        thinking_config: { include_thoughts: true, thinking_budget: 8_192 },
      },
    });
  });

  it('disables Gemini 2.5 thinking without requesting thoughts for effort none', async () => {
    const fetchMock = mockFetch();

    await collect(
      await googleRuntime().chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'gemini-2.5-flash-lite',
        reasoningEffort: 'none',
      }),
    );

    const { body } = lastBody(fetchMock);
    expect(body.extra_body).toEqual({
      google: { thinking_config: { thinking_budget: 0 } },
    });
  });
});
