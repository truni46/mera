import { eq } from 'drizzle-orm';

import type { Database } from '../client';
import {
  userMemories,
  userMemoryOperations,
  type NewUserMemory,
  type NewUserMemoryOperation,
  type UserMemoryItem,
} from '../schemas/memory';

/** Inserts one memory row. */
export async function insertMemory(db: Database, values: NewUserMemory): Promise<UserMemoryItem> {
  const rows = await db.insert(userMemories).values(values).returning();
  const row = rows[0];
  if (row === undefined) throw new Error('memory insert returned no row');
  return row;
}

export async function findMemoryById(db: Database, id: string): Promise<UserMemoryItem | null> {
  const rows = await db.select().from(userMemories).where(eq(userMemories.id, id)).limit(1);
  return rows[0] ?? null;
}

export async function updateMemoryById(
  db: Database,
  id: string,
  patch: Partial<NewUserMemory>,
): Promise<UserMemoryItem | null> {
  const rows = await db.update(userMemories).set(patch).where(eq(userMemories.id, id)).returning();
  return rows[0] ?? null;
}

/** Records an operation for the audit log and review queue. */
export async function insertMemoryOperation(
  db: Database,
  values: NewUserMemoryOperation,
): Promise<void> {
  await db.insert(userMemoryOperations).values(values);
}
