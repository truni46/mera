import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { auth } from '../../../../auth';
import { buildApi } from '../../../app';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const AUTH_HEADER = { authorization: 'Bearer test-session' };

function mockSessionAs(role: string): void {
  const session = {
    session: { id: 'session-1' },
    user: {
      id: 'user-1',
      email: 'user-1@mera.app',
      name: 'Demo User',
      username: 'user-1',
      role,
    },
  };
  vi.mocked(auth.api.getSession).mockImplementation((async (options: { headers: Headers }) =>
    options.headers.get('authorization') ? session : null) as never);
}

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('admin router', () => {
  it('requires authentication', async () => {
    const res = await app.request('/trpc/admin.me');
    expect(res.status).toBe(401);
  });

  it('reports non-admin sessions and blocks admin procedures', async () => {
    const meRes = await app.request('/trpc/admin.me', { headers: AUTH_HEADER });
    expect(meRes.status).toBe(200);
    const meBody = (await meRes.json()) as {
      result: { data: { json: { isAdmin: boolean; role: string } } };
    };
    expect(meBody.result.data.json).toMatchObject({ isAdmin: false, role: 'user' });

    const overviewRes = await app.request('/trpc/admin.overview', { headers: AUTH_HEADER });
    expect(overviewRes.status).toBe(403);

    const agentsRes = await app.request('/trpc/admin.agents.list', { headers: AUTH_HEADER });
    expect(agentsRes.status).toBe(403);
  });

  it('accepts admin role sessions', async () => {
    mockSessionAs('admin');
    const res = await app.request('/trpc/admin.me', { headers: AUTH_HEADER });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      result: { data: { json: { isAdmin: boolean; role: string } } };
    };
    expect(body.result.data.json).toMatchObject({ isAdmin: true, role: 'admin' });
  });
});
