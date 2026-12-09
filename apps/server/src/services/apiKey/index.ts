import { createHash, randomBytes } from 'node:crypto';
import {
  createApiKey,
  findApiKeyByHash,
  findUserById,
  listApiKeysByUser,
  markApiKeyUsed,
  revokeApiKeyById,
  type ApiKeyItem,
  type Database,
} from '@mera/db';

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  enabled: boolean;
  createdAt: string;
  lastUsedAt: string | null;
}

/** A freshly created key; `key` is the secret and is shown to the user once. */
export interface CreatedApiKey {
  id: string;
  name: string;
  key: string;
}

/** The account an API key resolves to. */
export interface ApiKeyUser {
  id: string;
  email: string;
  fullName: string | null;
}

const KEY_PREFIX = 'mera_';

function hashKey(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

function toRecord(row: ApiKeyItem): ApiKeyRecord {
  return {
    id: row.id,
    name: row.name,
    prefix: `${row.key.slice(0, KEY_PREFIX.length + 6)}…`,
    enabled: row.enabled !== false,
    createdAt: row.createdAt.toISOString(),
    lastUsedAt: row.lastUsedAt?.toISOString() ?? null,
  };
}

export async function createKey(
  db: Database,
  userId: string,
  name: string,
): Promise<CreatedApiKey> {
  const key = `${KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
  const row = await createApiKey(db, { userId, name, key, keyHash: hashKey(key) });
  return { id: row.id, name: row.name, key };
}

export async function listKeys(db: Database, userId: string): Promise<ApiKeyRecord[]> {
  const rows = await listApiKeysByUser(db, userId);
  return rows.map(toRecord);
}

export async function revokeKey(db: Database, userId: string, id: string): Promise<boolean> {
  const row = await revokeApiKeyById(db, id, userId);
  return row !== null;
}

/**
 * Resolves a presented API key to its owner: hashes it, finds a live (enabled,
 * unexpired) key, records the use and loads the account. Returns null when the
 * key is unknown, disabled or expired.
 */
export async function resolveApiKey(db: Database, raw: string): Promise<ApiKeyUser | null> {
  if (raw.trim() === '') return null;

  const row = await findApiKeyByHash(db, hashKey(raw));
  if (row === null || row.enabled === false) return null;
  if (row.expiresAt !== null && row.expiresAt.getTime() <= Date.now()) return null;

  await markApiKeyUsed(db, row.id);
  const user = await findUserById(db, row.userId);
  if (user === null) return null;
  return { id: user.id, email: user.email ?? '', fullName: user.fullName ?? null };
}
