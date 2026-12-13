import { createGenericEmbeddingClient } from '@mera/model-runtime';
import type { EmbeddingClient } from '@mera/model-runtime';
import { env } from '@mera/config';

let client: EmbeddingClient | null = null;

/** Embedding client built from the environment. Credentials are never logged. */
export function getEmbeddingClient(): EmbeddingClient {
  if (client !== null) return client;

  if (!env.embedding.baseUrl || !env.embedding.model) {
    throw new Error('Embedding is not configured (set EMBEDDING_BASE_URL and EMBEDDING_MODEL)');
  }

  client = createGenericEmbeddingClient({
    apiKey: env.embedding.apiKey || undefined,
    baseUrl: env.embedding.baseUrl,
    dimensions: env.embedding.dim || undefined,
    model: env.embedding.model,
  });
  return client;
}
