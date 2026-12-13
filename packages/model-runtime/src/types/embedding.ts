import type { TokenUsage } from './common';

export interface EmbedPayload {
  input: string[];
  model: string;
}

export interface EmbedResult {
  /** Vectors in input order. */
  embeddings: number[][];
  usage?: TokenUsage;
}
