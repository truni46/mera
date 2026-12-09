import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@mera/db', () => ({
  createApiKey: vi.fn(),
  findApiKeyByHash: vi.fn(),
  findUserById: vi.fn(),
  listApiKeysByUser: vi.fn(),
  markApiKeyUsed: vi.fn(),
  revokeApiKeyById: vi.fn(),
}));

import * as repo from '@mera/db';
import { createKey, listKeys, resolveApiKey, revokeKey } from '../index';

const db = {} as never;
const hash = (raw: string): string => createHash('sha256').update(raw).digest('hex');

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.markApiKeyUsed).mockResolvedValue(undefined);
});

describe('createKey', () => {
  it('stores the hash of the generated key and returns the secret once', async () => {
    vi.mocked(repo.createApiKey).mockResolvedValue({
      id: 'k1',
      name: 'CLI',
      key: 'mera_x',
      keyHash: 'h',
    } as never);

    const created = await createKey(db, 'u1', 'CLI');

    expect(created).toMatchObject({ id: 'k1', name: 'CLI' });
    expect(created.key.startsWith('mera_')).toBe(true);
    const values = vi.mocked(repo.createApiKey).mock.calls[0]![1];
    expect(values.keyHash).toBe(hash(values.key as string));
  });
});

describe('resolveApiKey', () => {
  it('resolves a valid key to its user and marks it used', async () => {
    vi.mocked(repo.findApiKeyByHash).mockResolvedValue({
      id: 'k1',
      userId: 'u1',
      enabled: true,
      expiresAt: null,
    } as never);
    vi.mocked(repo.findUserById).mockResolvedValue({
      id: 'u1',
      email: 'a@b.c',
      fullName: 'A',
    } as never);

    const user = await resolveApiKey(db, 'mera_x');

    expect(repo.findApiKeyByHash).toHaveBeenCalledWith(db, hash('mera_x'));
    expect(repo.markApiKeyUsed).toHaveBeenCalledWith(db, 'k1');
    expect(user).toEqual({ id: 'u1', email: 'a@b.c', fullName: 'A' });
  });

  it('rejects a disabled key', async () => {
    vi.mocked(repo.findApiKeyByHash).mockResolvedValue({ enabled: false } as never);

    expect(await resolveApiKey(db, 'mera_x')).toBeNull();
  });

  it('rejects an expired key', async () => {
    vi.mocked(repo.findApiKeyByHash).mockResolvedValue({
      enabled: true,
      expiresAt: new Date(Date.now() - 1000),
    } as never);

    expect(await resolveApiKey(db, 'mera_x')).toBeNull();
  });

  it('rejects a blank key without a lookup', async () => {
    expect(await resolveApiKey(db, '   ')).toBeNull();
    expect(repo.findApiKeyByHash).not.toHaveBeenCalled();
  });
});

describe('listKeys', () => {
  it('masks the stored key into a prefix', async () => {
    vi.mocked(repo.listApiKeysByUser).mockResolvedValue([
      {
        id: 'k1',
        name: 'CLI',
        key: 'mera_abcdefghijklmnop',
        enabled: true,
        createdAt: new Date('2026-01-01T00:00:00Z'),
        lastUsedAt: null,
      },
    ] as never);

    const keys = await listKeys(db, 'u1');

    expect(keys[0]).toMatchObject({ id: 'k1', name: 'CLI', enabled: true });
    expect(keys[0]!.prefix.startsWith('mera_')).toBe(true);
    expect(keys[0]!.prefix.endsWith('…')).toBe(true);
  });
});

describe('revokeKey', () => {
  it('reports whether a row was removed', async () => {
    vi.mocked(repo.revokeApiKeyById).mockResolvedValue({ id: 'k1' } as never);

    expect(await revokeKey(db, 'u1', 'k1')).toBe(true);
  });
});
