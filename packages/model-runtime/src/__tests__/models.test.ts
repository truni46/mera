import { ProviderId } from '@mera/model-catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelRuntime } from '..';

const createRuntime = () =>
  ModelRuntime.create({
    apiKey: 'test-key',
    baseUrl: 'https://api.test/v1/',
    provider: ProviderId.OpenAI,
  });

const createOpenRouterRuntime = () =>
  ModelRuntime.create({
    apiKey: 'test-key',
    baseUrl: 'https://openrouter.test/api/v1/',
    provider: ProviderId.OpenRouter,
  });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('ModelRuntime.listModels', () => {
  it('reads the provider catalog and keeps every entry', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: [
              { created: 1_700_000_000, id: 'gpt-4o-mini', owned_by: 'openai' },
              { id: 'text-embedding-3-small' },
              { id: 'whisper-1' },
              { id: 'dall-e-3' },
            ],
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const models = await createRuntime().listModels();

    expect(models).toEqual([
      { created: 1_700_000_000, id: 'gpt-4o-mini', ownedBy: 'openai' },
      { id: 'text-embedding-3-small' },
      { id: 'whisper-1' },
      { id: 'dall-e-3' },
    ]);

    const [url, init] = fetchMock.mock.calls[0]! as unknown as [string, RequestInit];
    expect(url).toBe('https://api.test/v1/models');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-key');
  });

  it('raises a typed error when the provider rejects the key', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ error: 'unauthorized' }), { status: 401 })),
    );

    await expect(createRuntime().listModels()).rejects.toMatchObject({
      type: 'InvalidApiKey',
    });
  });

  it('is a no-op capability for a runtime that does not implement it', async () => {
    const runtime = new ModelRuntime({
      provider: ProviderId.OpenAI,
    });

    await expect(runtime.listModels()).rejects.toMatchObject({
      type: 'CapabilityNotSupported',
    });
  });
});

describe('ModelRuntime.listModels with OpenRouter metadata', () => {
  it('maps modalities, prices, context and release date', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: [
                {
                  architecture: {
                    input_modalities: ['text', 'image'],
                    output_modalities: ['text'],
                  },
                  context_length: 128_000,
                  created: 1_715_558_400,
                  description: 'Omni model',
                  id: 'openai/gpt-4o',
                  name: 'OpenAI: GPT-4o',
                  pricing: {
                    completion: '0.00001',
                    input_cache_read: '0.00000125',
                    input_cache_write: '-1',
                    prompt: '0.0000025',
                  },
                  top_provider: { context_length: 128_000, max_completion_tokens: 16_384 },
                },
              ],
            }),
            { status: 200 },
          ),
      ),
    );

    const models = await createOpenRouterRuntime().listModels();

    expect(models).toEqual([
      {
        contextWindowTokens: 128_000,
        created: 1_715_558_400,
        description: 'Omni model',
        displayName: 'OpenAI: GPT-4o',
        id: 'openai/gpt-4o',
        inputModalities: ['text', 'image'],
        maxOutput: 16_384,
        outputModalities: ['text'],
        pricing: { cachedInput: 1.25, currency: 'USD', input: 2.5, output: 10 },
        releasedAt: '2024-05-13',
      },
    ]);
  });
});
