import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../services/user', () => ({
  getSettings: vi.fn(),
  updateSettings: vi.fn(),
}));

vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import superjson from 'superjson';
import { DEFAULT_SETTINGS } from '@mera/types';
import { buildApi } from '../../../app';
import { getSettings, updateSettings } from '../../../../services/user';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mockedGet = vi.mocked(getSettings);
const mockedUpdate = vi.mocked(updateSettings);
const AUTH_HEADER = { authorization: 'Bearer test-session' };

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('user.getSettings', () => {
  it('requires authentication', async () => {
    const res = await app.request('/trpc/user.getSettings');

    expect(res.status).toBe(401);
  });

  it('returns the service result', async () => {
    mockedGet.mockResolvedValue(DEFAULT_SETTINGS);

    const res = await app.request('/trpc/user.getSettings', { headers: AUTH_HEADER });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { data: { json: unknown } } };
    expect(body.result.data.json).toEqual(DEFAULT_SETTINGS);
  });
});

describe('user.updateSettings', () => {
  it('passes the payload to the service', async () => {
    mockedUpdate.mockResolvedValue(DEFAULT_SETTINGS);

    const res = await app.request('/trpc/user.updateSettings', {
      method: 'POST',
      headers: { ...AUTH_HEADER, 'content-type': 'application/json' },
      body: superjson.stringify({ theme: 'dark' }),
    });

    expect(res.status).toBe(200);
    expect(mockedUpdate).toHaveBeenCalledWith(expect.anything(), 'user-1', { theme: 'dark' });
  });

  it('rejects a non-object payload', async () => {
    const res = await app.request('/trpc/user.updateSettings', {
      method: 'POST',
      headers: { ...AUTH_HEADER, 'content-type': 'application/json' },
      body: superjson.stringify([1, 2, 3]),
    });

    expect(res.status).toBe(400);
    expect(mockedUpdate).not.toHaveBeenCalled();
  });
});
