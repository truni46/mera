export interface TokenUsage {
  cachedInputTokens?: number;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens?: number;
  totalTokens: number;
}

/** Runtime-construction options supplied by a provider's `params`. */
export interface ConstructorOptions {
  /**
   * Headers every request to this provider carries. Per-call
   * `RequestOptions.headers` override them.
   *
   * SECURITY: provider config only; never put user data here.
   */
  defaultHeaders?: Record<string, string>;
}

/**
 * Per-call options shared by every capability. These are runtime concerns, not
 * provider payload: none of them is serialized into the request body unless a
 * provider explicitly maps it (the `user` field).
 */
export interface RequestOptions {
  /**
   * Extra upstream headers, e.g. an attribution header an aggregator requires.
   *
   * SECURITY: headers may carry credentials. Never log them and never populate
   * this from untrusted user input.
   */
  headers?: Record<string, string>;
  /**
   * Metadata for hooks (billing, tracing). Never serialized into the body.
   *
   * SECURITY: hooks may persist this. Do not put API keys, prompts or other
   * personal data here.
   */
  metadata?: Record<string, unknown>;
  /** Called once the provider reports usage. */
  onUsage?: (usage: TokenUsage) => void | Promise<void>;
  /** Aborts the upstream request. */
  signal?: AbortSignal;
  /**
   * Stable, pseudonymous caller id forwarded to providers that accept a `user`
   * field. Providers with `noUserId` drop it.
   *
   * SECURITY: never pass an email, display name or raw account id. Upstream
   * providers may log this value; send an opaque hash instead.
   */
  user?: string;
}
