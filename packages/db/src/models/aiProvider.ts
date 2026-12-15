import { and, asc, eq } from 'drizzle-orm';

import type { Database } from '../client';
import { aiProviders, type AiProviderItem, type NewAiProviderItem } from '../schemas/aiProvider';

export async function listAiProvidersByUser(
  db: Database,
  userId: string,
): Promise<AiProviderItem[]> {
  return db
    .select()
    .from(aiProviders)
    .where(eq(aiProviders.userId, userId))
    .orderBy(asc(aiProviders.provider));
}

export async function findAiProvider(
  db: Database,
  userId: string,
  provider: string,
): Promise<AiProviderItem | null> {
  const rows = await db
    .select()
    .from(aiProviders)
    .where(and(eq(aiProviders.userId, userId), eq(aiProviders.provider, provider)))
    .limit(1);
  return rows[0] ?? null;
}

/** One credential per (user, provider): saving again replaces the stored key. */
export async function upsertAiProvider(
  db: Database,
  values: NewAiProviderItem,
): Promise<AiProviderItem> {
  const rows = await db
    .insert(aiProviders)
    .values(values)
    .onConflictDoUpdate({
      target: [aiProviders.userId, aiProviders.provider],
      set: {
        apiKeyEncrypted: values.apiKeyEncrypted,
        baseUrl: values.baseUrl ?? null,
        keyHint: values.keyHint,
        updatedAt: new Date(),
      },
    })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new Error('ai provider upsert returned no row');
  return row;
}

export async function deleteAiProvider(
  db: Database,
  userId: string,
  provider: string,
): Promise<boolean> {
  const rows = await db
    .delete(aiProviders)
    .where(and(eq(aiProviders.userId, userId), eq(aiProviders.provider, provider)))
    .returning({ id: aiProviders.id });
  return rows.length > 0;
}
