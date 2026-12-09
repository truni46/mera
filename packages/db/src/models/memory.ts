import { and, desc, eq, sql } from 'drizzle-orm';

import type { Database } from '../client';
import {
  userMemories,
  userMemoryEdges,
  userMemoryEntities,
  userMemoryEntityNames,
  userMemoryOperations,
  type NewUserMemory,
  type NewUserMemoryEdge,
  type NewUserMemoryEntity,
  type NewUserMemoryEntityName,
  type NewUserMemoryOperation,
  type UserMemoryEntityItem,
  type UserMemoryItem,
  type UserMemoryOperationItem,
} from '../schemas/memory';

/** Inserts one memory row. */
export async function insertMemory(db: Database, values: NewUserMemory): Promise<UserMemoryItem> {
  const rows = await db.insert(userMemories).values(values).returning();
  const row = rows[0];
  if (row === undefined) throw new Error('memory insert returned no row');
  return row;
}

/** Lists a live (not soft-deleted) memory by id. */
export async function findMemoryById(db: Database, id: string): Promise<UserMemoryItem | null> {
  const rows = await db.select().from(userMemories).where(eq(userMemories.id, id)).limit(1);
  return rows[0] ?? null;
}

/** The user's live memories, newest first. */
export async function listMemoriesByUser(
  db: Database,
  userId: string,
  limit: number,
): Promise<UserMemoryItem[]> {
  return db
    .select()
    .from(userMemories)
    .where(and(eq(userMemories.userId, userId), sql`${userMemories.isDeleted} IS NOT TRUE`))
    .orderBy(desc(userMemories.capturedAt))
    .limit(limit);
}

export async function updateMemoryById(
  db: Database,
  id: string,
  patch: Partial<NewUserMemory>,
): Promise<UserMemoryItem | null> {
  const rows = await db.update(userMemories).set(patch).where(eq(userMemories.id, id)).returning();
  return rows[0] ?? null;
}

/** Soft-deletes a memory, scoped to its owner. */
export async function softDeleteMemoryById(
  db: Database,
  id: string,
  userId: string,
): Promise<UserMemoryItem | null> {
  const rows = await db
    .update(userMemories)
    .set({ isDeleted: true, deletedAt: new Date() })
    .where(and(eq(userMemories.id, id), eq(userMemories.userId, userId)))
    .returning();
  return rows[0] ?? null;
}

/** Records an operation for the audit log and review queue. */
export async function insertMemoryOperation(
  db: Database,
  values: NewUserMemoryOperation,
): Promise<void> {
  await db.insert(userMemoryOperations).values(values);
}

/** The user's operations, optionally filtered by state, newest first. */
export async function listMemoryOperations(
  db: Database,
  userId: string,
  state?: 'pending' | 'applied' | 'rejected',
): Promise<UserMemoryOperationItem[]> {
  const conditions = [eq(userMemoryOperations.userId, userId)];
  if (state !== undefined) conditions.push(eq(userMemoryOperations.state, state));

  return db
    .select()
    .from(userMemoryOperations)
    .where(and(...conditions))
    .orderBy(desc(userMemoryOperations.createdAt));
}

export async function findMemoryOperationById(
  db: Database,
  id: string,
  userId: string,
): Promise<UserMemoryOperationItem | null> {
  const rows = await db
    .select()
    .from(userMemoryOperations)
    .where(and(eq(userMemoryOperations.id, id), eq(userMemoryOperations.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function updateMemoryOperationById(
  db: Database,
  id: string,
  patch: Partial<NewUserMemoryOperation>,
): Promise<void> {
  await db.update(userMemoryOperations).set(patch).where(eq(userMemoryOperations.id, id));
}

/** Resolves a normalized entity name to its entity (and its parent memory) for one user. */
export async function findMemoryEntityIdByName(
  db: Database,
  userId: string,
  normalized: string,
): Promise<{ entityId: string; userMemoryId: string | null } | null> {
  const rows = await db
    .select({
      entityId: userMemoryEntityNames.entityId,
      userMemoryId: userMemoryEntities.userMemoryId,
    })
    .from(userMemoryEntityNames)
    .innerJoin(userMemoryEntities, eq(userMemoryEntities.id, userMemoryEntityNames.entityId))
    .where(
      and(eq(userMemoryEntityNames.userId, userId), eq(userMemoryEntityNames.normalized, normalized)),
    )
    .limit(1);
  return rows[0] ?? null;
}

export async function insertMemoryEntity(
  db: Database,
  values: NewUserMemoryEntity,
): Promise<UserMemoryEntityItem> {
  const rows = await db.insert(userMemoryEntities).values(values).returning();
  const row = rows[0];
  if (row === undefined) throw new Error('entity insert returned no row');
  return row;
}

/** Records an entity name; a repeat of the same (entity, normalized) is ignored. */
export async function insertMemoryEntityName(
  db: Database,
  values: NewUserMemoryEntityName,
): Promise<void> {
  await db.insert(userMemoryEntityNames).values(values).onConflictDoNothing();
}

/** Adds a graph edge, or bumps its evidence count when the relation already exists. */
export async function upsertMemoryEdge(db: Database, values: NewUserMemoryEdge): Promise<void> {
  await db
    .insert(userMemoryEdges)
    .values(values)
    .onConflictDoUpdate({
      target: [
        userMemoryEdges.sourceMemoryId,
        userMemoryEdges.targetMemoryId,
        userMemoryEdges.relation,
      ],
      set: { evidenceCount: sql`${userMemoryEdges.evidenceCount} + 1` },
    });
}
