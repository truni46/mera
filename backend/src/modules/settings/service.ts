import { logger } from '../../config/logger';
import { findPreferences, savePreferences } from './repository';
import { DEFAULT_SETTINGS } from './types';

/** Falls back to the defaults on any read failure, like the Python service does. */
export async function getSettings(userId: string): Promise<Record<string, unknown>> {
  try {
    const preferences = await findPreferences(userId);
    if (preferences === null) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...preferences };
  } catch (error) {
    logger.error({ err: error, userId }, 'failed to read user settings');
    return { ...DEFAULT_SETTINGS };
  }
}

export async function updateSettings(
  userId: string,
  updates: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const current = await getSettings(userId);
  const merged = { ...current, ...updates };
  await savePreferences(userId, merged);
  logger.info({ userId }, 'updated user settings');
  return merged;
}
