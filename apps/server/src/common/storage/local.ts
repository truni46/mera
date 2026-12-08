import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve, sep } from 'node:path';
import type { StorageDriver } from './types';

/** Local-disk storage under `root`, used when R2 is disabled. */
export function createLocalStorage(root: string): StorageDriver {
  const base = resolve(root);

  const pathFor = (key: string) => {
    const target = resolve(base, key);
    // A key must stay under the root; reject `..` and absolute escapes.
    if (target !== base && !target.startsWith(base + sep)) {
      throw new Error(`Invalid storage key: ${key}`);
    }
    return target;
  };

  return {
    async put(key, body) {
      const target = pathFor(key);
      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, body);
    },
    async get(key) {
      return readFile(pathFor(key));
    },
    async delete(key) {
      await rm(pathFor(key), { force: true });
    },
    async exists(key) {
      try {
        await access(pathFor(key));
        return true;
      } catch {
        return false;
      }
    },
  };
}
