import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/client';
import { folders } from './model';
import type { FolderRow } from './model';
import type { FolderRecord } from './types';

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function toWire(row: FolderRow): FolderRecord {
  return {
    id: row.id,
    userId: row.userId,
    parentId: row.parentId,
    name: row.name ?? '',
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

export async function create(
  userId: string,
  name: string,
  parentId: string | null,
): Promise<FolderRecord> {
  const now = new Date();
  const rows = await db
    .insert(folders)
    .values({ id: randomUUID(), userId, parentId, name, createdAt: now, updatedAt: now })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new Error('folder insert returned no row');
  return toWire(row);
}

export async function findById(id: string): Promise<FolderRecord | null> {
  const rows = await db.select().from(folders).where(eq(folders.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? null : toWire(row);
}

export async function listByParent(
  userId: string,
  parentId: string | null,
): Promise<FolderRecord[]> {
  const rows = await db
    .select()
    .from(folders)
    .where(
      and(
        eq(folders.userId, userId),
        parentId === null ? isNull(folders.parentId) : eq(folders.parentId, parentId),
      ),
    )
    .orderBy(desc(folders.createdAt));
  return rows.map(toWire);
}

export async function rename(
  id: string,
  userId: string,
  name: string,
): Promise<FolderRecord | null> {
  const rows = await db
    .update(folders)
    .set({ name, updatedAt: new Date() })
    .where(and(eq(folders.id, id), eq(folders.userId, userId)))
    .returning();

  const row = rows[0];
  return row === undefined ? null : toWire(row);
}
