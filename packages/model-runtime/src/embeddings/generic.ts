import type { EmbeddingClient, EmbeddingClientOptions } from './types';

interface EmbeddingResponse {
  data?: { embedding?: number[] }[];
}

/**
 * OpenAI-compatible embedding client (`POST /embeddings`). The same code covers
 * OpenAI, OpenRouter, vLLM and Ollama's OpenAI shim — only the base URL, key and
 * model differ, mirroring how `createChatModel` funnels every LLM through one client.
 */
export function createGenericEmbeddingClient(options: EmbeddingClientOptions): EmbeddingClient {
  const baseUrl = options.baseUrl.replace(/\/+$/, '');

  return {
    model: options.model,
    dimensions: options.dimensions,
    async embed(texts) {
      if (texts.length === 0) return [];

      const response = await fetch(`${baseUrl}/embeddings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(options.apiKey ? { Authorization: `Bearer ${options.apiKey}` } : {}),
        },
        body: JSON.stringify({
          input: texts,
          model: options.model,
          ...(options.dimensions ? { dimensions: options.dimensions } : {}),
        }),
      });

      if (!response.ok) {
        // The provider body may echo part of the request; cap it so nothing huge or
        // secret-bearing lands in a log line.
        const detail = await response.text().catch(() => '');
        throw new Error(`Embedding request failed (${response.status}): ${detail.slice(0, 300)}`);
      }

      const payload = (await response.json()) as EmbeddingResponse;
      const data = payload.data ?? [];
      if (data.length !== texts.length) {
        throw new Error(
          `Embedding response returned ${data.length} vectors for ${texts.length} inputs`,
        );
      }

      return data.map((item) => {
        if (!Array.isArray(item.embedding)) {
          throw new Error('Embedding response is missing a vector');
        }
        return item.embedding;
      });
    },
  };
}
