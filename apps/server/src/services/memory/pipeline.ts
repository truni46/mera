import { env } from '@mera/config';
import { listMessagesByConversation, updateTask, type Database, type MessageRow } from '@mera/db';

import { chatModelFor, hasChatCredential } from '../aiProvider';
import { consolidateCandidates, type ConsolidateResult } from './consolidate';
import { extractCandidates, type ExtractionTurn } from './extract';

const HISTORY_LIMIT = 40;

export interface MemoryJob {
  userId: string;
  conversationId: string;
  taskId: string;
}

function errorPayload(error: unknown): { message: string; name: string } {
  return error instanceof Error
    ? { message: error.message, name: error.name }
    : { message: String(error), name: 'Error' };
}

function toTurns(rows: MessageRow[]): ExtractionTurn[] {
  const turns: ExtractionTurn[] = [];
  for (const row of rows) {
    if (row.content === null) continue;
    if (row.role !== 'user' && row.role !== 'assistant') continue;
    turns.push({ role: row.role, content: row.content });
  }
  return turns;
}

/**
 * The worker behind the async router: reads the conversation, asks the model for
 * durable memories, folds them into the memory base, and records the task's
 * outcome. Runs server-to-server, never in the chat request.
 */
export async function runMemoryExtraction(
  db: Database,
  job: MemoryJob,
): Promise<ConsolidateResult> {
  try {
    // Background extraction borrows the user's key; without one there is nothing
    // to run, and the task is closed as a no-op instead of an error.
    if (!(await hasChatCredential(db, job.userId, env.llm.provider))) {
      await updateTask(db, job.taskId, { status: 'success', duration: 0 });
      return { created: 0, updated: 0, pending: 0, skipped: 0 };
    }

    const rows = await listMessagesByConversation(db, job.conversationId, HISTORY_LIMIT, 0);
    const turns = toTurns(rows);
    const result: ConsolidateResult =
      turns.length === 0
        ? { created: 0, updated: 0, pending: 0, skipped: 0 }
        : await consolidateCandidates(
            db,
            job.userId,
            await extractCandidates(
              await chatModelFor(db, job.userId, env.llm.provider, env.llm.model),
              turns,
            ),
          );

    await updateTask(db, job.taskId, { status: 'success', duration: 0 });
    return result;
  } catch (error) {
    await updateTask(db, job.taskId, { status: 'error', error: errorPayload(error) });
    throw error;
  }
}
