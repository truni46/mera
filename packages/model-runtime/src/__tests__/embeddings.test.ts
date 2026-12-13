import { afterEach, describe, expect, it, vi } from 'vitest';
import { createGenericEmbeddingClient } from '../embeddings';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('createGenericEmbeddingClient', () => {
  it('posts to /embeddings and returns vectors in order', async () => {
    const fetchMock = vi.fn(async (_url: string, init: { body?: string }) => {
      const body = JSON.parse(init.body ?? '{}');
      const data = body.input.map((_: string, index: number) => ({ embedding: [index, index + 1] }));
      return new Response(JSON.stringify({ data }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);

    const client = createGenericEmbeddingClient({
      apiKey: 'secret',
      baseUrl: 'https://api.test/v1/',
      dimensions: 2,
      model: 'test-model',
    });

    const vectors = await client.embed(['a', 'b']);

    expect(vectors).toEqual([
      [0, 1],
      [1, 2],
    ]);

    const call = fetchMock.mock.calls[0]!;
    expect(call[0]).toBe('https://api.test/v1/embeddings');
    const init = call[1] as { body: string; headers: Record<string, string> };
    expect(init.headers.Authorization).toBe('Bearer secret');
    expect(JSON.parse(init.body)).toEqual({
      input: ['a', 'b'],
      model: 'test-model',
      dimensions: 2,
    });
  });

  it('throws on a non-ok response', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('bad key', { status: 401 })));

    const client = createGenericEmbeddingClient({ baseUrl: 'https://api.test', model: 'm' });
    await expect(client.embed(['a'])).rejects.toThrow(/401/);
  });

  it('skips the network for an empty batch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const client = createGenericEmbeddingClient({ baseUrl: 'https://api.test', model: 'm' });
    expect(await client.embed([])).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
