import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createLocalStorage } from '../local';

let root: string;

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), 'mera-storage-'));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe('createLocalStorage', () => {
  it('writes, reads and reports existence', async () => {
    const storage = createLocalStorage(root);
    await storage.put('global/abc.txt', Buffer.from('hello'));

    expect(await storage.exists('global/abc.txt')).toBe(true);
    expect((await storage.get('global/abc.txt')).toString()).toBe('hello');
  });

  it('treats a missing object as absent and deletes idempotently', async () => {
    const storage = createLocalStorage(root);
    expect(await storage.exists('global/missing.txt')).toBe(false);
    await expect(storage.delete('global/missing.txt')).resolves.toBeUndefined();
  });

  it('rejects a key escaping the root', async () => {
    const storage = createLocalStorage(root);
    await expect(storage.put('../escape.txt', Buffer.from('x'))).rejects.toThrow(
      /Invalid storage key/,
    );
  });
});
