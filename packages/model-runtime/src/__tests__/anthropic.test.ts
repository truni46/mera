import { ProviderId } from '@mera/model-catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelRuntime } from '..';
import type { ChatStreamEvent } from '..';

const sse = (...events: unknown[]) =>
  `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')}`;

const collect = async (events: AsyncIterable<ChatStreamEvent>) => {
  const collected: ChatStreamEvent[] = [];
  for await (const event of events) collected.push(event);
  return collected;
};

const runtimeFor = (baseUrl: string) =>
  ModelRuntime.create({ apiKey: 'anthropic-key', baseUrl, provider: ProviderId.Anthropic });

const lastRequest = (fetchMock: ReturnType<typeof vi.fn>) => {
  const [url, init] = fetchMock.mock.calls.at(-1)! as unknown as [string, RequestInit];
  return { body: init.body === undefined ? undefined : JSON.parse(init.body as string), init, url };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Anthropic payload normalization', () => {
  it('builds a Messages body with the provider default max_tokens', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(sse({ type: 'message_stop' }), {
          status: 200,
        }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor('https://api.anthropic.com').chat(
        {
          messages: [
            { content: 'You are Mera.', role: 'system' },
            { content: 'hi', role: 'user' },
            {
              content: '',
              role: 'assistant',
              toolCalls: [{ arguments: '{"q":"x"}', id: 'toolu_1', name: 'search' }],
            },
            { content: 'result', role: 'tool', toolCallId: 'toolu_1' },
            { content: 'next', role: 'user' },
          ],
          model: 'claude-opus-4-5',
          reasoningEffort: 'medium',
          stop: ['\n\n'],
          thinkingBudget: 1024,
          toolChoice: 'required',
          tools: [{ name: 'search', parameters: { type: 'object' } }],
        },
        { user: 'hashed-user' },
      ),
    );

    const { body, init, url } = lastRequest(fetchMock);
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect((init.headers as Record<string, string>)['x-api-key']).toBe('anthropic-key');
    expect((init.headers as Record<string, string>)['anthropic-version']).toBe('2023-06-01');

    expect(body).toMatchObject({
      max_tokens: 4096,
      metadata: { user_id: 'hashed-user' },
      model: 'claude-opus-4-5',
      output_config: { effort: 'medium' },
      stop_sequences: ['\n\n'],
      stream: true,
      system: 'You are Mera.',
      thinking: { budget_tokens: 1024, type: 'enabled' },
      tool_choice: { type: 'any' },
      tools: [{ input_schema: { type: 'object' }, name: 'search' }],
    });

    expect(body.messages).toEqual([
      { content: [{ text: 'hi', type: 'text' }], role: 'user' },
      {
        content: [{ id: 'toolu_1', input: { q: 'x' }, name: 'search', type: 'tool_use' }],
        role: 'assistant',
      },
      {
        content: [
          { content: 'result', tool_use_id: 'toolu_1', type: 'tool_result' },
          { text: 'next', type: 'text' },
        ],
        role: 'user',
      },
    ]);
  });

  it('maps effort to a manual thinking budget for Claude 4.5 Sonnet', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ type: 'message_stop' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor('https://api.anthropic.com').chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'claude-sonnet-4-5',
        reasoningEffort: 'high',
      }),
    );

    const { body } = lastRequest(fetchMock);
    expect(body).toMatchObject({
      max_tokens: 9216,
      model: 'claude-sonnet-4-5',
      thinking: { budget_tokens: 8192, type: 'enabled' },
    });
    expect(body.output_config).toBeUndefined();
  });

  it('uses adaptive thinking and effort for Claude 4.6+', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ type: 'message_stop' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor('https://api.anthropic.com').chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'claude-opus-4-6',
        reasoningEffort: 'none',
      }),
    );

    expect(lastRequest(fetchMock).body).toMatchObject({
      model: 'claude-opus-4-6',
      thinking: { type: 'disabled' },
    });
    expect(lastRequest(fetchMock).body.output_config).toBeUndefined();
  });

  it('does not double the /v1 segment on a gateway endpoint', async () => {
    const fetchMock = vi.fn(
      async () => new Response(sse({ type: 'message_stop' }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await collect(
      await runtimeFor('https://gateway.test/v1/').chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'm',
        temperature: 1.5,
      }),
    );

    expect(lastRequest(fetchMock).url).toBe('https://gateway.test/v1/messages');
    expect(lastRequest(fetchMock).body.temperature).toBe(1);
  });
});

describe('Anthropic stream normalization', () => {
  it('maps text, reasoning, tool deltas, usage and stop', async () => {
    const body = sse(
      {
        message: { usage: { cache_read_input_tokens: 2, input_tokens: 10 } },
        type: 'message_start',
      },
      { content_block: { text: '', type: 'text' }, index: 0, type: 'content_block_start' },
      { delta: { text: 'Hi', type: 'text_delta' }, index: 0, type: 'content_block_delta' },
      {
        delta: { thinking: 'plan', type: 'thinking_delta' },
        index: 0,
        type: 'content_block_delta',
      },
      {
        content_block: { id: 'toolu_1', name: 'search', type: 'tool_use' },
        index: 1,
        type: 'content_block_start',
      },
      {
        delta: { partial_json: '{"q":', type: 'input_json_delta' },
        index: 1,
        type: 'content_block_delta',
      },
      {
        delta: { partial_json: '"x"}', type: 'input_json_delta' },
        index: 1,
        type: 'content_block_delta',
      },
      {
        delta: { stop_reason: 'tool_use' },
        type: 'message_delta',
        usage: { output_tokens: 5 },
      },
      { type: 'message_stop' },
    );
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(body, { status: 200 })),
    );

    const events = await collect(
      await runtimeFor('https://api.anthropic.com').chat({
        messages: [{ content: 'hi', role: 'user' }],
        model: 'claude-test',
      }),
    );

    expect(events.filter((event) => event.type === 'text').map((event) => event.data)).toEqual([
      'Hi',
    ]);
    expect(events.filter((event) => event.type === 'reasoning').map((event) => event.data)).toEqual(
      ['plan'],
    );
    expect(
      events.filter((event) => event.type === 'tool_calls').map((event) => event.data),
    ).toEqual([
      [{ id: 'toolu_1', index: 1, name: 'search' }],
      [{ arguments: '{"q":', index: 1 }],
      [{ arguments: '"x"}', index: 1 }],
    ]);
    expect(events.find((event) => event.type === 'usage')).toEqual({
      data: { cachedInputTokens: 2, inputTokens: 12, outputTokens: 5, totalTokens: 17 },
      type: 'usage',
    });
    expect(events.find((event) => event.type === 'stop')).toEqual({
      data: 'tool_use',
      type: 'stop',
    });
  });
});

describe('Anthropic listModels', () => {
  it('reads the Messages model catalog', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: [
              {
                created_at: '2025-09-29T00:00:00Z',
                display_name: 'Claude Sonnet 4.5',
                id: 'claude-sonnet-4-5',
              },
            ],
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const models = await runtimeFor('https://api.anthropic.com').listModels();

    expect(models).toEqual([
      {
        created: Math.floor(Date.parse('2025-09-29T00:00:00Z') / 1000),
        displayName: 'Claude Sonnet 4.5',
        id: 'claude-sonnet-4-5',
        releasedAt: '2025-09-29',
      },
    ]);
    expect(lastRequest(fetchMock).url).toBe('https://api.anthropic.com/v1/models');
  });
});
