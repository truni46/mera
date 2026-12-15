import type { TokenUsage } from './common';

export interface RerankPayload {
  documents: string[];
  model: string;
  query: string;
  topN?: number;
}

export interface RerankResultItem {
  /** Position of the document in the input array. */
  index: number;
  score: number;
}

export interface RerankResult {
  results: RerankResultItem[];
  usage?: TokenUsage;
}
