import { describe, expect, it, vi } from 'vitest';

import { createRestApp, type OpenApiDeps } from '../app';

function deps(overrides: Partial<OpenApiDeps> = {}): OpenApiDeps {
  return {
    checkDatabase: vi.fn(async () => true),
    resolveApiKey: vi.fn(async () => null),
    listConversations: vi.fn(async () => ({ items: [], nextCursor: null })),
    getConversation: vi.fn(async () => null),
    listMessages: vi.fn(async () => null),
    ...overrides,
  };
}

interface Body {
  success: boolean;
  data?: unknown;
  code?: string;
}

describe('public REST', () => {
  it('wraps the health check in the success envelope', async () => {
    const res = await createRestApp(deps()).request('/api/v1/health');

    expect(res.status).toBe(200);
    const body = (await res.json()) as Body;
    expect(body.success).toBe(true);
    expect(body.data).toMatchObject({ status: 'ok', db: 'connected' });
  });

  it('reports 503 when the database is down', async () => {
    const app = createRestApp(deps({ checkDatabase: vi.fn(async () => false) }));

    const res = await app.request('/api/v1/health');

    expect(res.status).toBe(503);
    expect(((await res.json()) as Body).data).toMatchObject({ status: 'degraded' });
  });

  it('rejects /me without an API key', async () => {
    const res = await createRestApp(deps()).request('/api/v1/me');

    expect(res.status).toBe(401);
    expect(await res.json()).toMatchObject({ success: false, code: 'UNAUTHORIZED' });
  });

  it('returns the user for a valid API key', async () => {
    const app = createRestApp(
      deps({ resolveApiKey: vi.fn(async () => ({ id: 'u1', email: 'a@b.c', fullName: 'A' })) }),
    );

    const res = await app.request('/api/v1/me', { headers: { 'x-api-key': 'mera_test' } });

    expect(res.status).toBe(200);
    expect(((await res.json()) as Body).data).toEqual({ id: 'u1', email: 'a@b.c', fullName: 'A' });
  });

  it('serves the OpenAPI document', async () => {
    const res = await createRestApp(deps()).request('/api/v1/openapi.json');

    expect(res.status).toBe(200);
    const body = (await res.json()) as { openapi: string };
    expect(body.openapi).toBe('3.1.0');
  });

  it('serves the Scalar docs page', async () => {
    const res = await createRestApp(deps()).request('/api/v1/docs');

    expect(res.status).toBe(200);
    expect(await res.text()).toContain('api-reference');
  });

  it('answers an unknown path with the error envelope', async () => {
    const res = await createRestApp(deps()).request('/api/v1/nope');

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ success: false, code: 'NOT_FOUND' });
  });
});

const authUser = { id: 'u1', email: 'a@b.c', fullName: 'A' };

describe('public REST conversations', () => {
  it('lists conversations for the key owner', async () => {
    const app = createRestApp(
      deps({
        resolveApiKey: vi.fn(async () => authUser),
        listConversations: vi.fn(async () => ({
          items: [{ id: 'c1', title: 'Hi', createdAt: 't', updatedAt: 't' }],
          nextCursor: 'cursor-1',
        })),
      }),
    );

    const res = await app.request('/api/v1/conversations', { headers: { 'x-api-key': 'k' } });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { nextCursor: string | null } };
    expect(body.data.nextCursor).toBe('cursor-1');
  });

  it('maps a missing conversation to 404', async () => {
    const app = createRestApp(deps({ resolveApiKey: vi.fn(async () => authUser) }));

    const res = await app.request('/api/v1/conversations/c1', { headers: { 'x-api-key': 'k' } });

    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ success: false, code: 'NOT_FOUND' });
  });

  it('maps missing messages to 404', async () => {
    const app = createRestApp(deps({ resolveApiKey: vi.fn(async () => authUser) }));

    const res = await app.request('/api/v1/conversations/c1/messages', {
      headers: { 'x-api-key': 'k' },
    });

    expect(res.status).toBe(404);
  });
});
