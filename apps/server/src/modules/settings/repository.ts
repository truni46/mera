import { eq } from 'drizzle-orm';
import { db } from '../../db/client';
import { users } from '../auth/model';

export async function findPreferences(userId: string): Promise<Record<string, unknown> | null> {
  const rows = await db
    .select({ preferences: users.preferences })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const value = rows[0]?.preferences;
  if (value === null || value === undefined) return null;
  return value as Record<string, unknown>;
}

export async function savePreferences(
  userId: string,
  preferences: Record<string, unknown>,
): Promise<void> {
  await db.update(users).set({ preferences }).where(eq(users.id, userId));
}
