import { resolve } from 'node:path';
import { env } from '@mera/config';
import { createLocalStorage } from './local';
import { createR2Storage } from './r2';
import type { StorageDriver } from './types';

export type { StorageDriver } from './types';

export const uploadRoot = resolve(env.repoRoot, 'data', 'uploads');

let driver: StorageDriver | null = null;

function resolveR2Endpoint(): string {
  if (env.r2.endpoint) return env.r2.endpoint;
  if (env.r2.accountId) return `https://${env.r2.accountId}.r2.cloudflarestorage.com`;
  return '';
}

/** The active storage backend: R2 when enabled, local disk otherwise. */
export function getStorage(): StorageDriver {
  if (driver !== null) return driver;

  if (env.r2.enabled) {
    const endpoint = resolveR2Endpoint();
    if (!endpoint) throw new Error('R2 is enabled but no endpoint or account id is configured');
    driver = createR2Storage({
      accessKeyId: env.r2.accessKeyId,
      bucket: env.r2.bucket,
      endpoint,
      region: env.r2.region,
      secretAccessKey: env.r2.secretAccessKey,
    });
  } else {
    driver = createLocalStorage(uploadRoot);
  }

  return driver;
}

/** Content-addressed key; the extension stays so a parser can still pick a loader by name. */
export function objectKey(hashId: string, filename: string): string {
  const dot = filename.lastIndexOf('.');
  const ext = dot > 0 ? filename.slice(dot).toLowerCase() : '';
  return `global/${hashId}${ext}`;
}
