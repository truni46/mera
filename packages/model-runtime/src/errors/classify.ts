import { RuntimeError } from './RuntimeError';
import type { ErrorTypeOverrides } from './types';
import { RuntimeErrorType } from './types';

/** Upstream error codes that mean "the prompt does not fit", not "bad request". */
const CONTEXT_WINDOW_CODES = new Set([
  'context_length_exceeded',
  'context_window_exceeded',
  'string_above_max_length',
]);

const MAX_DETAIL_LENGTH = 300;

export const classifyStatus = (
  status: number,
  overrides?: ErrorTypeOverrides,
): RuntimeErrorType => {
  if (status === 401 || status === 403) {
    return overrides?.invalidAPIKey ?? RuntimeErrorType.InvalidApiKey;
  }
  if (status === 429) return RuntimeErrorType.RateLimit;
  if (status >= 500) return RuntimeErrorType.ProviderUnavailable;
  if (status >= 400) return overrides?.bizError ?? RuntimeErrorType.BadRequest;
  return overrides?.bizError ?? RuntimeErrorType.ProviderError;
};

const readErrorCode = (body: unknown): string | undefined => {
  if (typeof body !== 'object' || body === null) return undefined;
  const record = body as Record<string, unknown>;
  const error = record.error;
  if (typeof error === 'object' && error !== null) {
    const inner = error as Record<string, unknown>;
    if (typeof inner.code === 'string') return inner.code;
    if (typeof inner.type === 'string') return inner.type;
  }
  return typeof record.code === 'string' ? record.code : undefined;
};

export const classifyProviderError = (
  status: number,
  body: unknown,
  overrides?: ErrorTypeOverrides,
): RuntimeErrorType => {
  const code = readErrorCode(body);
  if (code && CONTEXT_WINDOW_CODES.has(code)) return RuntimeErrorType.ContextWindowExceeded;
  return classifyStatus(status, overrides);
};

const tryParseJson = (text: string): unknown => {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
};

/**
 * Builds the typed error for a failed upstream response. The body is capped so a
 * provider echo cannot dump a whole request (or a key) into a log line.
 */
export const errorFromResponse = async (
  response: Response,
  provider: string,
  overrides?: ErrorTypeOverrides,
) => {
  const text = await response.text().catch(() => '');
  const detail = text.slice(0, MAX_DETAIL_LENGTH);
  const type = classifyProviderError(response.status, tryParseJson(text), overrides);

  return RuntimeError.create(type, `Provider "${provider}" responded ${response.status}`, {
    detail,
    provider,
    status: response.status,
  });
};
