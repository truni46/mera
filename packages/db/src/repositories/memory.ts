import { and, eq, inArray, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import type { Database } from '../client';
import { userMemories } from '../schemas/memory';

export interface MemorySearchResult {
  id: string;
  title: string | null;
  summary: string | null;
  details: string | null;
  distance: number;
}

export interface MemorySearchOptions {
  topK: number;
}

/**
 * Cosine-nearest memories for `embedding`, scoped to the owner. Matches on the
 * closer of the summary and details vectors; pgvector's `<=>` is the cosine
 * distance (lower is closer), and LEAST ignores a NULL side.
 */
export async function searchMemories(
  db: Database,
  userId: string,
  embedding: number[],
  options: MemorySearchOptions,
): Promise<MemorySearchResult[]> {
  const vector = `[${embedding.join(',')}]`;
  const distance = sql<number>`LEAST(${userMemories.summaryVector} <=> ${vector}::vector, ${userMemories.detailsVector} <=> ${vector}::vector)`;

  const conditions: SQL[] = [
    eq(userMemories.userId, userId),
    sql`(${userMemories.summaryVector} IS NOT NULL OR ${userMemories.detailsVector} IS NOT NULL)`,
    sql`${userMemories.isDeleted} IS NOT TRUE`,
  ];

  const rows = await db
    .select({
      id: userMemories.id,
      title: userMemories.title,
      summary: userMemories.summary,
      details: userMemories.details,
      distance,
    })
    .from(userMemories)
    .where(and(...conditions))
    .orderBy(distance)
    .limit(options.topK);

  return rows
    .filter((row) => typeof row.distance === 'number')
    .map((row) => ({
      id: row.id,
      title: row.title,
      summary: row.summary,
      details: row.details,
      distance: row.distance,
    }));
}

/** Bumps the access counters for the memories a turn recalled. */
export async function touchMemories(db: Database, ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await db
    .update(userMemories)
    .set({
      accessedCount: sql`${userMemories.accessedCount} + 1`,
      lastAccessedAt: new Date(),
    })
    .where(inArray(userMemories.id, ids));
}
