import { logger } from '@mera/config';
import { findUserSettings, type Database } from '@mera/db';

import { triggerMemoryExtraction } from './trigger';

/**
 * Fires memory extraction after a chat turn when the user enabled it. Best-effort:
 * a missing settings row (memory off) is the common case, and any failure here
 * must never disturb the turn that triggered it, so it is logged and dropped.
 */
export async function maybeExtractMemory(
  db: Database,
  userId: string,
  conversationId: string,
): Promise<void> {
  try {
    const settings = await findUserSettings(db, userId);
    const memory = (settings?.memory ?? null) as { enabled?: boolean } | null;
    if (memory?.enabled !== true) return;

    await triggerMemoryExtraction(db, { userId, conversationId });
  } catch (error) {
    logger.error({ err: error, userId, conversationId }, 'memory extraction trigger failed');
  }
}
