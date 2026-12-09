import { beforeEach, describe, expect, it, vi } from 'vitest';
import superjson from 'superjson';

vi.mock('../../../../services/apiKey', () => ({
  createKey: vi.fn(),
  listKeys: vi.fn(),
  revokeKey: vi.fn(),
}));

vi.mock('../../../../auth', () => ({ auth: { api: { getSession: vi.fn() } } }));

import { buildApi } from '../../../app';
import * as apiKeyService from '../../../../services/apiKey';
import { mockSession } from '../../../../test/auth';

const app = buildApi();
const mocked = vi.mocked(apiKeyService);
const AUTH_HEADER = { authorization: 'Bearer test-session' };
const JSON_HEADER = { ...AUTH_HEADER, 'content-type': 'application/json' };

function post(path: string, input: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: JSON_HEADER,
    body: superjson.stringify(input),
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  mockSession();
});

describe('apiKey.create', () => {
  it('passes the name to the service', async () => {
    mocked.createKey.mockResolvedValue({ id: 'k1', name: 'CLI', key: 'mera_secret' });

    const res = await post('/trpc/apiKey.create', { name: 'CLI' });

    expect(res.status).toBe(200);
    expect(mocked.createKey).toHaveBeenCalledWith(expect.anything(), 'user-1', 'CLI');
  });
});

describe('apiKey.revoke', () => {
  it('maps a missing key to NOT_FOUND', async () => {
    mocked.revokeKey.mockResolvedValue(false);

    const res = await post('/trpc/apiKey.revoke', { id: 'k1' });

    expect(res.status).toBe(404);
  });

  it('reports success', async () => {
    mocked.revokeKey.mockResolvedValue(true);

    const res = await post('/trpc/apiKey.revoke', { id: 'k1' });

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ result: { data: { json: { success: true } } } });
  });
});
