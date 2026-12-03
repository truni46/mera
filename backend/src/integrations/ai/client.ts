import { env } from '../../config/env';
import { logger } from '../../config/logger';

export interface PythonCallOptions {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  /** Forwarded so the Python service sees the caller, not the gateway. */
  token: string;
  body?: unknown;
}

/**
 * The only place the gateway talks to the Python service by request rather than
 * by proxying. Used for work that needs the vector store, which stays Python's.
 */
export async function callPython(path: string, options: PythonCallOptions): Promise<unknown> {
  const url = `${env.pythonUrl.replace(/\/$/, '')}${path}`;
  const response = await fetch(url, {
    method: options.method,
    headers: {
      Authorization: `Bearer ${options.token}`,
      ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });

  const text = await response.text();
  if (!response.ok) {
    logger.warn({ status: response.status, path, body: text.slice(0, 200) }, 'python call failed');
    throw new Error(`python ${options.method} ${path} failed with ${response.status}`);
  }

  try {
    return text ? JSON.parse(text) : null;
  } catch {
    return text;
  }
}
