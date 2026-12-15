import { ProviderId } from '@mera/model-catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelRuntime } from '..';

const sse = (...chunks: unknown[]) =>
  `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`;

const anthropicSse = (...events: unknown[]) =>
  `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')}`;

const lastBody = (fetchMock: ReturnType<typeof vi.fn>, index = -1) => {
  const call = fetchMock.mock.calls.at(index)!;
  const init = call[1] as RequestInit;
  return JSON.parse(init.body as string) as Record<string, unknown>;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('generateObject', () => {
  it('enforces a JSON schema over the OpenAI chat stream', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          sse(
            { choices: [{ delta: { content: '{"answer":' } }] },
            { choices: [{ delta: { content: ' 42}' } }] },
            { choices: [{ delta: {}, finish_reason: 'stop' }] },
            { choices: [], usage: { completion_tokens: 3, prompt_tokens: 5, total_tokens: 8 } },
          ),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const onUsage = vi.fn();
    const runtime = ModelRuntime.create({
      apiKey: 'test-key',
      baseUrl: 'https://api.test/v1',
      provider: ProviderId.OpenAI,
    });
    const result = await runtime.generateObject<{ answer: number }>(
      {
        messages: [{ content: 'What is the answer?', role: 'user' }],
        model: 'gpt-test',
        name: 'answer',
        schema: { properties: { answer: { type: 'number' } }, required: ['answer'], type: 'object' },
        strict: true,
        temperature: 0,
      },
      { onUsage },
    );

    expect(result).toEqual({
      object: { answer: 42 },
      usage: { inputTokens: 5, outputTokens: 3, totalTokens: 8 },
    });
    expect(onUsage).toHaveBeenCalledTimes(1);
    expect(lastBody(fetchMock)).toMatchObject({
      response_format: {
        json_schema: {
          name: 'answer',
          schema: { properties: { answer: { type: 'number' } }, required: ['answer'], type: 'object' },
          strict: true,
        },
        type: 'json_schema',
      },
      temperature: 0,
    });
  });

  it('falls back to a forced tool call when json_schema is rejected', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response('{"error":{"message":"This response_format type is unavailable now"}}', {
          status: 400,
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          sse(
            {
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        function: { arguments: '{"answer":', name: 'answer' },
                        id: 'call_1',
                        index: 0,
                      },
                    ],
                  },
                },
              ],
            },
            {
              choices: [
                {
                  delta: {
                    tool_calls: [{ function: { arguments: '7}' }, index: 0 }],
                  },
                },
              ],
            },
            { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
          ),
          { status: 200 },
        ),
      );
    vi.stubGlobal('fetch', fetchMock);

    const runtime = ModelRuntime.create({
      apiKey: 'test-key',
      baseUrl: 'https://api.test/v1',
      provider: ProviderId.OpenAI,
    });
    const result = await runtime.generateObject(
      {
        messages: [{ content: 'Answer', role: 'user' }],
        model: 'm',
        name: 'answer',
        schema: { properties: { answer: { type: 'number' } }, type: 'object' },
      },
    );

    expect(result.object).toEqual({ answer: 7 });
    expect(lastBody(fetchMock, 0).response_format).toBeDefined();
    expect(lastBody(fetchMock, 1)).toMatchObject({
      tool_choice: { function: { name: 'answer' }, type: 'function' },
      tools: [
        {
          function: {
            name: 'answer',
            parameters: { properties: { answer: { type: 'number' } }, type: 'object' },
          },
          type: 'function',
        },
      ],
    });
    expect(lastBody(fetchMock, 1).response_format).toBeUndefined();
  });

  it('uses forced tool calling directly for DeepSeek', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          sse(
            {
              choices: [
                {
                  delta: {
                    tool_calls: [
                      {
                        function: { arguments: '{"ok":true}', name: 'result' },
                        id: 'call_1',
                        index: 0,
                      },
                    ],
                  },
                },
              ],
            },
            { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
          ),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const runtime = ModelRuntime.create({
      apiKey: 'test-key',
      baseUrl: 'https://api.deepseek.com/v1',
      provider: ProviderId.DeepSeek,
    });
    const result = await runtime.generateObject({
      messages: [{ content: 'Result', role: 'user' }],
      model: 'deepseek-chat',
      name: 'result',
      schema: { properties: { ok: { type: 'boolean' } }, type: 'object' },
    });

    expect(result.object).toEqual({ ok: true });
    expect(lastBody(fetchMock).response_format).toBeUndefined();
    expect(lastBody(fetchMock).tool_choice).toEqual({
      function: { name: 'result' },
      type: 'function',
    });
  });

  it('uses a forced tool call through the Anthropic Messages adapter', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          anthropicSse(
            {
              message: { usage: { input_tokens: 8, output_tokens: 0 } },
              type: 'message_start',
            },
            {
              content_block: { id: 'toolu_1', name: 'answer', type: 'tool_use' },
              index: 0,
              type: 'content_block_start',
            },
            {
              delta: { partial_json: '{"answer":', type: 'input_json_delta' },
              index: 0,
              type: 'content_block_delta',
            },
            {
              delta: { partial_json: '"yes"}', type: 'input_json_delta' },
              index: 0,
              type: 'content_block_delta',
            },
            {
              delta: { stop_reason: 'tool_use' },
              type: 'message_delta',
              usage: { output_tokens: 4 },
            },
            { type: 'message_stop' },
          ),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const runtime = ModelRuntime.create({
      apiKey: 'anthropic-key',
      baseUrl: 'https://api.anthropic.com',
      provider: ProviderId.Anthropic,
    });
    const result = await runtime.generateObject<{ answer: string }>({
      messages: [{ content: 'Answer yes', role: 'user' }],
      model: 'claude-test',
      name: 'answer',
      schema: { properties: { answer: { type: 'string' } }, required: ['answer'], type: 'object' },
    });

    expect(result).toEqual({
      object: { answer: 'yes' },
      usage: { inputTokens: 8, outputTokens: 4, totalTokens: 12 },
    });
    expect(lastBody(fetchMock)).toMatchObject({
      max_tokens: 4096,
      tool_choice: { name: 'answer', type: 'tool' },
      tools: [
        {
          input_schema: {
            properties: { answer: { type: 'string' } },
            required: ['answer'],
            type: 'object',
          },
          name: 'answer',
        },
      ],
    });
  });

  it('raises a typed error without leaking model output on invalid JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            sse({ choices: [{ delta: { content: 'not-json secret text' } }] }),
            { status: 200 },
          ),
      ),
    );

    const runtime = ModelRuntime.create({
      apiKey: 'test-key',
      baseUrl: 'https://api.test/v1',
      provider: ProviderId.OpenAI,
    });

    await expect(
      runtime.generateObject({
        messages: [{ content: 'Answer', role: 'user' }],
        model: 'm',
        name: 'answer',
        schema: { type: 'object' },
      }),
    ).rejects.toMatchObject({
      message: expect.not.stringContaining('secret text'),
      type: 'ProviderError',
    });
  });
});
