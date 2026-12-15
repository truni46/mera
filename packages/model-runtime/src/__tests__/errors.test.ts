import { ProviderId } from '@mera/model-catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAnthropicCompatibleRuntime,
  createOpenAICompatibleRuntime,
  ModelRuntime,
  RuntimeErrorType,
} from '..';

const sse = (...events: unknown[]) =>
  `${events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')}`;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('errorType overrides', () => {
  it('replaces auth and generic business error classifications', async () => {
    const factory = createOpenAICompatibleRuntime({
      errorType: {
        bizError: RuntimeErrorType.ProviderError,
        invalidAPIKey: RuntimeErrorType.ProviderUnavailable,
      },
      provider: ProviderId.OpenAI,
    });
    const runtime = new ModelRuntime(factory({ apiKey: 'k', baseUrl: 'https://api.test/v1' }));

    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
    await expect(
      runtime.chat({ messages: [{ content: 'hi', role: 'user' }], model: 'm' }),
    ).rejects.toMatchObject({ type: RuntimeErrorType.ProviderUnavailable });

    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })));
    await expect(
      runtime.chat({ messages: [{ content: 'hi', role: 'user' }], model: 'm' }),
    ).rejects.toMatchObject({ type: RuntimeErrorType.ProviderError });
  });

  it('keeps known context overflow classification over the bizError override', async () => {
    const factory = createOpenAICompatibleRuntime({
      errorType: { bizError: RuntimeErrorType.ProviderError },
      provider: ProviderId.OpenAI,
    });
    const runtime = new ModelRuntime(factory({ apiKey: 'k', baseUrl: 'https://api.test/v1' }));

    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('{"error":{"code":"context_length_exceeded"}}', { status: 400 }),
      ),
    );

    await expect(
      runtime.chat({ messages: [{ content: 'hi', role: 'user' }], model: 'm' }),
    ).rejects.toMatchObject({ type: RuntimeErrorType.ContextWindowExceeded });
  });

  it('uses bizError for errors streamed by the Anthropic protocol', async () => {
    const factory = createAnthropicCompatibleRuntime({
      errorType: { bizError: RuntimeErrorType.RateLimit },
      provider: ProviderId.Anthropic,
    });
    const runtime = new ModelRuntime(factory({ apiKey: 'k', baseUrl: 'https://api.anthropic.com' }));
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            sse({ error: { message: 'overloaded' }, type: 'error' }),
            { status: 200 },
          ),
      ),
    );

    const events = await runtime.chat({
      messages: [{ content: 'hi', role: 'user' }],
      model: 'claude-test',
    });
    await expect(
      (async () => {
        for await (const _event of events) {
          // consume
        }
      })(),
    ).rejects.toMatchObject({ type: RuntimeErrorType.RateLimit });
  });
});
