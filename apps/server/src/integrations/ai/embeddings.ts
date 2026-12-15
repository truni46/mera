import { env } from '@mera/config';

export interface EmbeddingClient {
  readonly dimensions: number | undefined;
  readonly model: string;
  /** Embeds a batch of texts, preserving input order. */
  embed: (texts: string[]) => Promise<number[][]>;
}

interface EmbeddingClientOptions {
  apiKey?: string;
  baseUrl: string;
  dimensions?: number;
  model: string;
}

interface EmbeddingResponse {
  data?: { embedding?: number[] }[];
}

/**
 * Temporary OpenAI-compatible embedding client (`POST /embeddings`) owned by the
 * server integration. Embeddings will be redesigned in `@mera/model-runtime`
 * following LobeHub's capability layout.
 */
function createEmbeddingClient(options: EmbeddingClientOptions): EmbeddingClient {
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

let client: EmbeddingClient | null = null;

/** Embedding client built from the environment. Credentials are never logged. */
export function getEmbeddingClient(): EmbeddingClient {
  if (client !== null) return client;

  if (!env.embedding.baseUrl || !env.embedding.model) {
    throw new Error('Embedding is not configured (set EMBEDDING_BASE_URL and EMBEDDING_MODEL)');
  }

  client = createEmbeddingClient({
    apiKey: env.embedding.apiKey || undefined,
    baseUrl: env.embedding.baseUrl,
    dimensions: env.embedding.dim || undefined,
    model: env.embedding.model,
  });
  return client;
}
