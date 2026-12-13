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
