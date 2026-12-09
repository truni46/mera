import { logger } from '@mera/config';
import { buildMemoryContext, type MemoryContextItem } from '@mera/context';
import { searchMemories, touchMemories, type Database } from '@mera/db';

import { getEmbeddingClient } from '../../integrations/ai/embeddings';
import { getMemorySettings } from './manage';

const DEFAULT_TOP_K = 5;
const DEFAULT_MIN_SCORE = 0.3;

export interface RecalledMemory extends MemoryContextItem {
  score: number;
}

export interface RecallOptions {
  topK?: number;
  minScore?: number;
}

export interface MemoryRecallOptions {
  /** The agent's own toggle; null or undefined falls back to the user's setting. */
  agentMemoryEnabled?: boolean | null;
}

/**
 * Embeds the query and returns the memories whose vectors are nearest, scored by
 * cosine similarity (1 - distance) and filtered by `minScore`. Recalled memories
 * get their access counters bumped.
 */
export async function recallMemories(
  db: Database,
  userId: string,
  query: string,
  options: RecallOptions = {},
): Promise<RecalledMemory[]> {
  const text = query.trim();
  if (text === '') return [];

  const [embedding] = await getEmbeddingClient().embed([text]);
  if (embedding === undefined) return [];

  const rows = await searchMemories(db, userId, embedding, { topK: options.topK ?? DEFAULT_TOP_K });
  const minScore = options.minScore ?? DEFAULT_MIN_SCORE;

  const memories: RecalledMemory[] = [];
  for (const row of rows) {
    const content = (row.summary ?? row.details ?? '').trim();
    if (content === '') continue;
    const score = 1 - row.distance;
    if (score < minScore) continue;
    memories.push({ id: row.id, text: content, score });
  }

  await touchMemories(
    db,
    memories.map((memory) => memory.id),
  );
  return memories;
}

/**
 * Builds the system-prompt memory block for a turn, but only when the user
 * enabled memory. Recall is best-effort: a failure (an unconfigured embedding
 * provider, a search error) is logged and the turn continues without memories
 * rather than failing.
 */
export async function memoryFor(
  db: Database,
  userId: string,
  query: string,
  options: MemoryRecallOptions = {},
): Promise<string | undefined> {
  try {
    const enabled =
      options.agentMemoryEnabled === undefined || options.agentMemoryEnabled === null
        ? (await getMemorySettings(db, userId)).enabled
        : options.agentMemoryEnabled;
    if (!enabled) return undefined;

    const memories = await recallMemories(db, userId, query);
    if (memories.length === 0) return undefined;
    return buildMemoryContext(memories);
  } catch (error) {
    logger.error({ err: error, userId }, 'memory recall failed');
    return undefined;
  }
}
