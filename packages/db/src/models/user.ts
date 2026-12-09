import { eq } from 'drizzle-orm';
import type { Database } from '../client';
import { users, type UserItem } from '../schemas';

/** Reads the user's stored preferences, or null when none are saved yet. */
export async function findPreferences(
  db: Database,
  userId: string,
): Promise<Record<string, unknown> | null> {
  const rows = await db
    .select({ preference: users.preference })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  const value = rows[0]?.preference;
  if (value === null || value === undefined) return null;
  return value;
}

/** Overwrites the user's stored preferences. */
export async function updatePreferences(
  db: Database,
  userId: string,
  preferences: Record<string, unknown>,
): Promise<void> {
  await db.update(users).set({ preference: preferences }).where(eq(users.id, userId));
}

export async function findUserById(db: Database, userId: string): Promise<UserItem | null> {
  const rows = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  return rows[0] ?? null;
}
