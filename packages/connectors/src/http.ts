import { ToolSourceError } from '@mera/tools';

interface ApiErrorDetail {
  reason?: string;
  message?: string;
  status?: string;
}

const RATE_LIMIT_REASONS = new Set([
  'ratelimitexceeded',
  'userratelimitexceeded',
  'quotaexceeded',
  'dailylimitexceeded',
  'ratelimited',
]);

function sanitizeMessage(raw: string): string | undefined {
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned === '') return undefined;
  return cleaned.length > 400 ? `${cleaned.slice(0, 397)}...` : cleaned;
}

/** Extracts a safe reason/message from structured provider error payloads (e.g. Google API errors). */
function extractApiErrorDetail(payload: unknown): ApiErrorDetail | undefined {
  if (payload === null || typeof payload !== 'object') return undefined;
  const error = (payload as { error?: unknown }).error;
  if (error === null || typeof error !== 'object') return undefined;
  const record = error as Record<string, unknown>;
  const hasCode = typeof record.code === 'number' || typeof record.code === 'string';
  const status = typeof record.status === 'string' ? record.status : undefined;
  if (!hasCode && status === undefined) return undefined;
  let reason: string | undefined;
  if (Array.isArray(record.errors)) {
    for (const item of record.errors) {
      if (item === null || typeof item !== 'object') continue;
      const value = (item as Record<string, unknown>).reason;
      if (typeof value === 'string' && value !== '') {
        reason = value;
        break;
      }
    }
  }
  const message = typeof record.message === 'string' ? sanitizeMessage(record.message) : undefined;
  return {
    ...(reason === undefined ? {} : { reason }),
    ...(message === undefined ? {} : { message }),
    ...(status === undefined ? {} : { status }),
  };
}

/** Maps a non-2xx connector HTTP status to a safe ToolSourceError. */
export function mapConnectorHttpError(
  status: number,
  service = 'connector',
  payload?: unknown,
): ToolSourceError {
  const apiError = extractApiErrorDetail(payload);
  const details: Record<string, unknown> = { status };
  if (apiError?.reason !== undefined) details.reason = apiError.reason;
  if (apiError?.status !== undefined) details.providerStatus = apiError.status;
  const suffix = apiError?.message === undefined ? '' : ` ${apiError.message}`;

  if (status === 401) {
    return new ToolSourceError(
      'authorization',
      `The ${service} authorization was rejected (HTTP 401). Reconnect the connector.`,
      { retryable: false, details },
    );
  }
  if (status === 429 || (status === 403 && RATE_LIMIT_REASONS.has((apiError?.reason ?? '').toLowerCase()))) {
    const reasonText = apiError?.reason === undefined ? '' : `, ${apiError.reason}`;
    return new ToolSourceError(
      'rate_limit',
      `The ${service} service rate-limited the request (HTTP ${status}${reasonText}).${suffix}`,
      { retryable: true, details },
    );
  }
  if (status === 403) {
    const reasonText = apiError?.reason === undefined ? '' : `, ${apiError.reason}`;
    return new ToolSourceError(
      'authorization',
      `The ${service} service denied the request (HTTP 403${reasonText}).${suffix}`,
      { retryable: false, details },
    );
  }
  if (status === 404) {
    return new ToolSourceError('not_found', `The requested ${service} resource was not found.`, {
      retryable: false,
      details,
    });
  }
  if (status === 400 || status === 422) {
    return new ToolSourceError(
      'validation',
      `The ${service} service rejected the request as invalid (HTTP ${status}).`,
      { retryable: false, details },
    );
  }
  if (status >= 500) {
    return new ToolSourceError(
      'connection',
      `The ${service} service is temporarily unavailable (HTTP ${status}).`,
      { retryable: true, details },
    );
  }
  return new ToolSourceError(
    'connection',
    `The ${service} request failed (HTTP ${status}).`,
    { retryable: false, details },
  );
}

export interface ConnectorRequestInit {
  method?: string;
  headers?: Record<string, string>;
  body?: RequestInit['body'];
  signal?: AbortSignal;
}

/**
 * Sends an authenticated connector request and returns the raw Response.
 * Network failures and non-2xx statuses become typed ToolSourceErrors.
 */
export async function connectorRequest(
  fetchImpl: typeof fetch,
  url: string,
  accessToken: string,
  service: string,
  init: ConnectorRequestInit = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    authorization: `Bearer ${accessToken}`,
    accept: 'application/json',
    'content-type': 'application/json',
    ...init.headers,
  };

  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: init.method ?? 'GET',
      headers,
      body: init.body,
      signal: init.signal,
    });
  } catch (error) {
    if (error instanceof Error && (error.name === 'AbortError' || error.name === 'TimeoutError')) {
      throw new ToolSourceError('timeout', `The ${service} request timed out.`);
    }
    throw new ToolSourceError('connection', `Could not reach the ${service} service.`);
  }

  if (!response.ok) {
    let payload: unknown;
    try {
      const text = await response.text();
      payload = text.length <= 50_000 ? (JSON.parse(text) as unknown) : undefined;
    } catch {
      payload = undefined;
    }
    throw mapConnectorHttpError(response.status, service, payload);
  }
  return response;
}

/** Parses a JSON response body, mapping malformed payloads to a connection error. */
export async function readJson<T>(response: Response, service: string): Promise<T> {
  try {
    return (await response.json()) as T;
  } catch {
    throw new ToolSourceError('connection', `The ${service} service returned an invalid JSON response.`);
  }
}

/** Reads a JSON response for 204/empty-body endpoints. */
export async function readJsonOrEmpty<T>(response: Response, service: string): Promise<T | undefined> {
  if (response.status === 204) return undefined;
  const text = await response.text();
  if (text === '') return undefined;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ToolSourceError('connection', `The ${service} service returned an invalid JSON response.`);
  }
}

/** Serializes JSON args for connector requests with the JSON content type. */
export const JSON_HEADERS: Record<string, string> = {
  'content-type': 'application/json',
};
