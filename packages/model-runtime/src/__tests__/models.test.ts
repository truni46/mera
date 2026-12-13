import { ProviderId } from '@mera/model-catalog';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ModelRuntime } from '..';

const createRuntime = () =>
  ModelRuntime.create({
    apiKey: 'test-key',
    baseUrl: 'https://api.test/v1/',
    provider: ProviderId.OpenAI,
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
