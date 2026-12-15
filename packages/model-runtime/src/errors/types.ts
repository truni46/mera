export const RuntimeErrorType = {
  BadRequest: 'BadRequest',
  CapabilityNotSupported: 'CapabilityNotSupported',
  ContextWindowExceeded: 'ContextWindowExceeded',
  InvalidApiKey: 'InvalidApiKey',
  ProviderError: 'ProviderError',
  ProviderUnavailable: 'ProviderUnavailable',
  RateLimit: 'RateLimit',
  UnknownProvider: 'UnknownProvider',
} as const;

export type RuntimeErrorType = (typeof RuntimeErrorType)[keyof typeof RuntimeErrorType];

/**
 * Provider-level error classification overrides. Known upstream conditions
 * (context overflow, rate limit, 5xx) keep their own types; these only replace
 * the auth and business-error fallbacks.
 */
export interface ErrorTypeOverrides {
  /** Fallback for unrecognized provider errors (4xx and unclassified statuses). */
  bizError?: RuntimeErrorType;
  /** Replaces `InvalidApiKey` for 401/403 responses. */
  invalidAPIKey?: RuntimeErrorType;
}
