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
});
