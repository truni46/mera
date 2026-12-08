export interface EmbeddingClientOptions {
  apiKey?: string;
  baseUrl: string;
  /**
   * Optional requested vector size. The stored `embeddings` column has a fixed
   * dimension, so this must match it; providers that ignore `dimensions` are fine.
   */
  dimensions?: number;
  model: string;
}

/** Calls an embedding model. It only talks to the provider — no DB, no vector store. */
export interface EmbeddingClient {
  readonly dimensions: number | undefined;
  readonly model: string;
  /** Embeds a batch of texts, preserving input order. */
  embed: (texts: string[]) => Promise<number[][]>;
}
