import { ProviderId } from '@mera/model-catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelRuntime, reasoningCapability } from '..';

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

describe('reasoningCapability', () => {
  it('maps each provider to the reasoning control shape it accepts', () => {
    expect(reasoningCapability(ProviderId.Ollama, 'qwen3')).toMatchObject({
      canDisable: true,
      defaultEffort: 'none',
      efforts: ['high'],
      mode: 'toggle',
    });
    expect(reasoningCapability(ProviderId.OpenAI, 'gpt-5.6')).toMatchObject({
      canDisable: false,
      efforts: ['minimal', 'low', 'medium', 'high'],
      mode: 'effort',
    });
    expect(reasoningCapability(ProviderId.OpenAI, 'gpt-4o')).toMatchObject({
      efforts: ['low', 'medium', 'high'],
      mode: 'effort',
    });
  });
});

describe('ModelRuntime.listModels with Ollama capabilities', () => {
  it('marks models whose /api/show reports thinking', async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/models')) {
        return new Response(JSON.stringify({ data: [{ id: 'qwen3' }, { id: 'llama3' }] }), {
          status: 200,
        });
      }
      if (url.endsWith('/api/show')) {
        const body = JSON.parse(String(init?.body)) as { model: string };
        return new Response(
          JSON.stringify({
            capabilities: body.model === 'qwen3' ? ['completion', 'thinking'] : ['completion'],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const runtime = ModelRuntime.create({
      apiKey: '',
      baseUrl: 'http://localhost:11434/v1',
      provider: ProviderId.Ollama,
    });
    const models = await runtime.listModels();

    expect(models).toEqual([
      { id: 'qwen3', supportsReasoning: true },
      { id: 'llama3', supportsReasoning: false },
    ]);
    expect(fetchMock.mock.calls.map(([url]) => String(url))).toContain(
      'http://localhost:11434/api/show',
    );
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

  it('reads per-model reasoning capabilities from OpenRouter', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: [
                {
                  id: 'anthropic/claude-sonnet-4.6',
                  reasoning: {
                    default_effort: 'medium',
                    default_enabled: true,
                    mandatory: false,
                    supported_efforts: ['high', 'medium', 'low'],
                  },
                  supported_parameters: ['reasoning', 'tools'],
                },
              ],
            }),
            { status: 200 },
          ),
      ),
    );

    const models = await createOpenRouterRuntime().listModels();

    expect(models[0]?.reasoning).toEqual({
      canDisable: true,
      defaultEffort: 'medium',
      efforts: ['low', 'medium', 'high'],
      mode: 'effort',
    });
  });

  it('ignores reasoning metadata when the model does not accept reasoning params', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: [
                {
                  id: 'rekaai/reka-edge',
                  reasoning: { mandatory: false },
                  supported_parameters: ['temperature', 'tools'],
                },
              ],
            }),
            { status: 200 },
          ),
      ),
    );

    const models = await createOpenRouterRuntime().listModels();

    expect(models[0]?.reasoning).toBeUndefined();
  });

  it('skips OpenRouter models that do not expose chat completions', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              data: [
                {
                  id: 'google/gemini-helium:batch',
                  endpoints: ['/api/v1/batches'],
                },
                {
                  id: 'google/gemini-helium',
                  endpoints: ['/api/v1/chat/completions'],
                },
              ],
            }),
            { status: 200 },
          ),
      ),
    );

    const models = await createOpenRouterRuntime().listModels();

    expect(models.map((model) => model.id)).toEqual(['google/gemini-helium']);
  });
});
