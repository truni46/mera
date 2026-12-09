import { eq } from 'drizzle-orm';

import type { Database } from '../client';
import { userSettings, type UserSettingsItem } from '../schemas/user';

/** Reads a user's settings row, or null when they have none yet. */
export async function findUserSettings(
  db: Database,
  userId: string,
): Promise<UserSettingsItem | null> {
  const rows = await db.select().from(userSettings).where(eq(userSettings.id, userId)).limit(1);
  return rows[0] ?? null;
}

/** Upserts the user's `memory` settings block. */
export async function updateUserSettingsMemory(
  db: Database,
  userId: string,
  memory: Record<string, unknown>,
): Promise<void> {
  await db
    .insert(userSettings)
    .values({ id: userId, memory })
    .onConflictDoUpdate({ target: userSettings.id, set: { memory } });
}
