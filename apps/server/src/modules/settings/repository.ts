import { eq } from 'drizzle-orm';
import { users } from '@mera/db';
import { db } from '../../db/client';

export async function findPreferences(userId: string): Promise<Record<string, unknown> | null> {
  const rows = await db
    .select({ preference: users.preference })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const value = rows[0]?.preference;
  if (value === null || value === undefined) return null;
  return value as Record<string, unknown>;
}

export async function savePreferences(
  userId: string,
  preferences: Record<string, unknown>,
): Promise<void> {
  await db.update(users).set({ preference: preferences }).where(eq(users.id, userId));
}
