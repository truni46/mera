import { logger } from '@mera/config';
import { findPreferences, updatePreferences, type Database } from '@mera/db';
import { DEFAULT_SETTINGS, type AppSettings } from '@mera/types';

/** Falls back to the defaults on any read failure. */
export async function getSettings(db: Database, userId: string): Promise<AppSettings> {
  try {
    const preferences = await findPreferences(db, userId);
    if (preferences === null) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(preferences as Partial<AppSettings>) };
  } catch (error) {
    logger.error({ err: error, userId }, 'failed to read user settings');
    return { ...DEFAULT_SETTINGS };
  }
}

export async function updateSettings(
  db: Database,
  userId: string,
  updates: Record<string, unknown>,
): Promise<AppSettings> {
  const current = await getSettings(db, userId);
  const merged = { ...current, ...updates } as AppSettings;
  await updatePreferences(db, userId, merged);
  logger.info({ userId }, 'updated user settings');
  return merged;
}
