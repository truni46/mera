import { ToolSourceError } from '@mera/tools';

/** Maps a non-2xx connector HTTP status to a safe ToolSourceError. */
export function mapConnectorHttpError(status: number, service = 'connector'): ToolSourceError {
  const details = { status };
  if (status === 401) {
    return new ToolSourceError(
      'authorization',
      `The ${service} authorization was rejected (HTTP 401). Reconnect the connector.`,
      { retryable: false, details },
    );
  }
  if (status === 403 || status === 429) {
    return new ToolSourceError(
      'rate_limit',
      `The ${service} service denied or rate-limited the request (HTTP ${status}).`,
      { retryable: status === 429, details },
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

  if (!response.ok) throw mapConnectorHttpError(response.status, service);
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
