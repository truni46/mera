import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../app';
import { mockSession } from '../../../test/auth';

const app = buildApi();

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('GET /trpc/user.me', () => {
  it('rejects an unauthenticated call', async () => {
    const res = await app.request('/trpc/user.me');

    expect(res.status).toBe(401);
  });

  it('returns the session user', async () => {
    const res = await app.request('/trpc/user.me', {
      headers: { authorization: 'Bearer test-session' },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { json: Record<string, unknown> } } };
    expect(body.result.data.json).toMatchObject({
      id: 'user-1',
      email: 'user-1@mera.app',
      fullName: 'Demo User',
    });
  });
});
