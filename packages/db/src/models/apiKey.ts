import { and, desc, eq } from 'drizzle-orm';

import type { Database } from '../client';
import { apiKeys, type ApiKeyItem, type NewApiKeyItem } from '../schemas/apiKey';

export async function createApiKey(db: Database, values: NewApiKeyItem): Promise<ApiKeyItem> {
  const rows = await db.insert(apiKeys).values(values).returning();
  const row = rows[0];
  if (row === undefined) throw new Error('api key insert returned no row');
  return row;
}

export async function listApiKeysByUser(db: Database, userId: string): Promise<ApiKeyItem[]> {
  return db
    .select()
    .from(apiKeys)
    .where(eq(apiKeys.userId, userId))
    .orderBy(desc(apiKeys.createdAt));
}

/** Looks up a key by its hash — the only value stored for the secret. */
export async function findApiKeyByHash(db: Database, keyHash: string): Promise<ApiKeyItem | null> {
  const rows = await db.select().from(apiKeys).where(eq(apiKeys.keyHash, keyHash)).limit(1);
  return rows[0] ?? null;
}

export async function revokeApiKeyById(
  db: Database,
  id: string,
  userId: string,
): Promise<ApiKeyItem | null> {
  const rows = await db
    .delete(apiKeys)
    .where(and(eq(apiKeys.id, id), eq(apiKeys.userId, userId)))
    .returning();
  return rows[0] ?? null;
}

export async function markApiKeyUsed(db: Database, id: string): Promise<void> {
  await db.update(apiKeys).set({ lastUsedAt: new Date() }).where(eq(apiKeys.id, id));
}
