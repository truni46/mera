import {
  findMemoryById,
  findMemoryOperationById,
  findUserSettings,
  listMemoriesByUser,
  listMemoryOperations as listOperations,
  softDeleteMemoryById,
  updateMemoryById,
  updateMemoryOperationById,
  updateUserSettingsMemory,
  type Database,
  type UserMemoryItem,
  type UserMemoryOperationItem,
} from '@mera/db';
import {
  DEFAULT_MEMORY_SETTINGS,
  type MemoryOperationRecord,
  type MemoryRecord,
  type MemorySettings,
} from '@mera/types';

import { getEmbeddingClient } from '../../integrations/ai/embeddings';

const LIST_LIMIT = 200;

function toMemoryRecord(row: UserMemoryItem): MemoryRecord {
  return {
    id: row.id,
    title: row.title,
    summary: row.summary,
    details: row.details,
    category: row.memoryCategory,
    type: row.memoryType,
    tags: row.tags ?? [],
    state: row.state,
    userLocked: row.userLocked,
    accessedCount: row.accessedCount,
    lastAccessedAt: row.lastAccessedAt?.toISOString() ?? null,
    capturedAt: row.capturedAt.toISOString(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toOperationRecord(row: UserMemoryOperationItem): MemoryOperationRecord {
  return {
    id: row.id,
    op: row.op,
    actor: row.actor,
    state: row.state,
    confidence: row.confidence,
    reason: row.reason,
    targets: row.targets ?? null,
    before: row.before ?? null,
    after: row.after ?? null,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  };
}

export async function listMemories(db: Database, userId: string): Promise<MemoryRecord[]> {
  const rows = await listMemoriesByUser(db, userId, LIST_LIMIT);
  return rows.map(toMemoryRecord);
}

export async function getMemory(
  db: Database,
  userId: string,
  memoryId: string,
): Promise<MemoryRecord | null> {
  const row = await findMemoryById(db, memoryId);
  if (row === null || row.userId !== userId || row.isDeleted === true) return null;
  return toMemoryRecord(row);
}

export interface MemoryUpdate {
  title?: string | null;
  summary?: string | null;
  details?: string | null;
  tags?: string[];
}

/**
 * Applies a user edit and locks the memory, so consolidation will not overwrite
 * it. Editing the summary re-embeds it; a provider failure leaves the old vector
 * in place rather than failing the edit.
 */
export async function updateMemory(
  db: Database,
  userId: string,
  memoryId: string,
  patch: MemoryUpdate,
): Promise<MemoryRecord | null> {
  const existing = await findMemoryById(db, memoryId);
  if (existing === null || existing.userId !== userId || existing.isDeleted === true) return null;

  const summary = patch.summary?.trim();
  let summaryVector: number[] | undefined;
  if (summary !== undefined && summary !== '') {
    try {
      [summaryVector] = await getEmbeddingClient().embed([summary]);
    } catch {
      summaryVector = undefined;
    }
  }

  const row = await updateMemoryById(db, memoryId, {
    ...(patch.title !== undefined ? { title: patch.title } : {}),
    ...(summary !== undefined ? { summary: patch.summary ?? null } : {}),
    ...(summaryVector !== undefined ? { summaryVector } : {}),
    ...(patch.details !== undefined ? { details: patch.details } : {}),
    ...(patch.tags !== undefined ? { tags: patch.tags } : {}),
    userLocked: true,
  });
  return row === null ? null : toMemoryRecord(row);
}

export async function deleteMemory(
  db: Database,
  userId: string,
  memoryId: string,
): Promise<boolean> {
  const row = await softDeleteMemoryById(db, memoryId, userId);
  return row !== null;
}

export async function getMemorySettings(db: Database, userId: string): Promise<MemorySettings> {
  const settings = await findUserSettings(db, userId);
  const memory = (settings?.memory ?? null) as Partial<MemorySettings> | null;
  return { ...DEFAULT_MEMORY_SETTINGS, enabled: memory?.enabled === true };
}

export async function updateMemorySettings(
  db: Database,
  userId: string,
  patch: MemorySettings,
): Promise<MemorySettings> {
  const next = { ...(await getMemorySettings(db, userId)), ...patch };
  await updateUserSettingsMemory(db, userId, { ...next });
  return next;
}

/** The pending review queue. */
export async function listMemoryOperations(
  db: Database,
  userId: string,
): Promise<MemoryOperationRecord[]> {
  const rows = await listOperations(db, userId, 'pending');
  return rows.map(toOperationRecord);
}

/**
 * Resolves a pending operation: `apply` promotes the memory to `active` (so it may
 * be recalled), `reject` soft-deletes it. Either way the operation is closed.
 */
export async function resolveMemoryOperation(
  db: Database,
  userId: string,
  operationId: string,
  decision: 'apply' | 'reject',
): Promise<boolean> {
  const operation = await findMemoryOperationById(db, operationId, userId);
  if (operation === null) return false;

  const memoryId = (operation.targets as { memoryId?: string } | null)?.memoryId;
  if (memoryId !== undefined) {
    if (decision === 'apply') await updateMemoryById(db, memoryId, { state: 'active' });
    else await softDeleteMemoryById(db, memoryId, userId);
  }

  await updateMemoryOperationById(db, operationId, {
    state: decision === 'apply' ? 'applied' : 'rejected',
    resolvedAt: new Date(),
  });
  return true;
}
