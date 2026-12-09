import { env, logger } from '@mera/config';
import { createTask, updateTask, type Database } from '@mera/db';

import { signInternalJwt } from '../../common/internalJwt';

export interface MemoryTriggerJob {
  userId: string;
  conversationId: string;
}

function errorPayload(error: unknown): { message: string; name: string } {
  return error instanceof Error
    ? { message: error.message, name: error.name }
    : { message: String(error), name: 'Error' };
}

/**
 * Creates a `memory-extraction` task and hands the job to the HTTP async router,
 * which reads the conversation and folds extracted memories into the base. Runs
 * server-to-server so the chat turn never waits on it.
 */
export async function triggerMemoryExtraction(
  db: Database,
  job: MemoryTriggerJob,
): Promise<string> {
  const taskId = await createTask(db, job.userId, 'memory-extraction', 'processing');

  try {
    const token = await signInternalJwt();
    const response = await fetch(`${env.internal.appUrl}/webapi/async/memory/extract`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ...job, taskId }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(
        `async router memory/extract responded ${response.status}: ${detail.slice(0, 200)}`,
      );
    }
  } catch (error) {
    logger.error({ err: error, ...job }, 'failed to start memory extraction');
    await updateTask(db, taskId, { status: 'error', error: errorPayload(error) });
    throw error;
  }

  return taskId;
}
