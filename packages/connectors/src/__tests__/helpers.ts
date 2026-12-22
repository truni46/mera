import { expect, vi } from 'vitest';
import type { ToolDescriptor, ToolSource, ToolSourceContext } from '@mera/tools';

export interface RecordedRequest {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

export const TEST_CONTEXT: ToolSourceContext = { userId: 'user-1' };

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function createMockFetch(
  handler: (request: RecordedRequest) => Response | Promise<Response>,
): { fetch: typeof fetch; requests: RecordedRequest[] } {
  const requests: RecordedRequest[] = [];
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headerList = new Headers(init?.headers);
    const headers: Record<string, string> = {};
    headerList.forEach((value, key) => {
      headers[key.toLowerCase()] = value;
    });
    const request: RecordedRequest = {
      url,
      method: init?.method ?? 'GET',
      headers,
      body: init?.body,
    };
    requests.push(request);
    return handler(request);
  });
  return { fetch: fetchMock as unknown as typeof fetch, requests };
}

export function stringBody(body: unknown): string {
  if (typeof body === 'string') return body;
  if (typeof body === 'object' && body !== null) {
    if (body instanceof URLSearchParams) return body.toString();
    if (body instanceof Uint8Array) return Buffer.from(body).toString('utf8');
    if (body instanceof ArrayBuffer) return Buffer.from(body).toString('utf8');
  }
  throw new Error('Unsupported request body type in test helper.');
}

export async function findDescriptor(
  source: ToolSource,
  originalName: string,
): Promise<ToolDescriptor> {
  const descriptors = await source.listTools(TEST_CONTEXT);
  const descriptor = descriptors.find((item) => item.originalName === originalName);
  if (descriptor === undefined) throw new Error(`Missing tool descriptor: ${originalName}`);
  return descriptor;
}

export async function expectToolErrorCode(
  promise: Promise<unknown>,
  code: string,
): Promise<Error & { code: string; details?: Record<string, unknown> }> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(Error);
    const typed = error as Error & { code?: string; details?: Record<string, unknown> };
    expect(typed.code).toBe(code);
    return typed as Error & { code: string; details?: Record<string, unknown> };
  }
  throw new Error(`Expected rejection with code "${code}", but the promise resolved.`);
}
