import { ProviderId } from '@mera/model-catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOpenAICompatibleRuntime, ModelRuntime } from '..';

const sse = (...chunks: unknown[]) =>
  `${chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('')}data: [DONE]\n\n`;

const collect = async (events: AsyncIterable<unknown>) => {
  const collected: unknown[] = [];
  for await (const event of events) collected.push(event);
  return collected;
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('raw debug logging', () => {
  it('logs request bodies and stream chunks without consuming production events', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            sse(
              { choices: [{ delta: { content: 'hello' } }] },
              { choices: [{ delta: {}, finish_reason: 'stop' }] },
            ),
            { status: 200 },
          ),
      ),
    );

    const factory = createOpenAICompatibleRuntime({
      debug: { chatCompletion: () => true },
      provider: ProviderId.OpenAI,
    });
    const runtime = new ModelRuntime(factory({ apiKey: 'secret-key', baseUrl: 'https://api.test/v1' }));

    const events = await collect(
      await runtime.chat({ messages: [{ content: 'hi', role: 'user' }], model: 'm' }),
    );

    expect(events).toContainEqual({ data: 'hello', type: 'text' });
    expect(logSpy).toHaveBeenCalledWith(
      '[mera-model-runtime] openai chat request',
      expect.stringContaining('"model":"m"'),
    );
    expect(logSpy.mock.calls.flat().join('\n')).not.toContain('secret-key');

    await vi.waitFor(() => {
      expect(logSpy.mock.calls.some((call) => String(call[0]).includes('chunk 0'))).toBe(true);
    });
  });

  it('stays silent unless the provider debug flag is enabled', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(sse({ choices: [{ delta: { content: 'ok' } }] }), { status: 200 }),
      ),
    );

    const runtime = ModelRuntime.create({
      apiKey: 'test-key',
      baseUrl: 'https://api.test/v1',
      provider: ProviderId.OpenAI,
    });
    await collect(
      await runtime.chat({ messages: [{ content: 'hi', role: 'user' }], model: 'm' }),
    );

    expect(logSpy).not.toHaveBeenCalled();
  });

  it('uses the generateObject debug switch for structured output requests', async () => {
    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            sse({ choices: [{ delta: { content: '{"ok":true}' } }] }),
            { status: 200 },
          ),
      ),
    );

    const factory = createOpenAICompatibleRuntime({
      debug: { generateObject: () => true },
      provider: ProviderId.OpenAI,
    });
    const runtime = new ModelRuntime(factory({ apiKey: 'test-key', baseUrl: 'https://api.test/v1' }));

    await runtime.generateObject({
      messages: [{ content: 'Answer', role: 'user' }],
      model: 'm',
      name: 'answer',
      schema: { type: 'object' },
    });

    expect(logSpy).toHaveBeenCalledWith(
      '[mera-model-runtime] openai generateObject request',
      expect.stringContaining('"response_format"'),
    );
  });
});
