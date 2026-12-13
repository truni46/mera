export interface TokenUsage {
  cachedInputTokens?: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens?: number;
  totalTokens: number;
}

/**
 * Per-call options shared by every capability. These are runtime concerns, not
 * provider payload: none of them is serialized into the request body.
 */
export interface RequestOptions {
  /** Extra upstream headers, e.g. an attribution header an aggregator requires. */
  headers?: Record<string, string>;
  /** Called once the provider reports usage. */
  onUsage?: (usage: TokenUsage) => void | Promise<void>;
  /** Aborts the upstream request. */
  signal?: AbortSignal;
}
