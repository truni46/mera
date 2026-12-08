import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { documents } from '@mera/db';
import { db } from '../../db/client';
import { FOLDER_FILE_TYPE } from './types';
import type { ContentsRecord, DocumentRecord, DocumentUpdates, FolderRecord } from './types';

type DocumentRow = typeof documents.$inferSelect;

/** Soft-deleted rows are treated as gone; a NULL `isDeleted` counts as live. */
const live = sql`${documents.isDeleted} IS NOT TRUE`;
const notFolder = sql`${documents.fileType} <> ${FOLDER_FILE_TYPE}`;

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function toFolder(row: DocumentRow): FolderRecord {
  return {
    id: row.id,
    userId: row.userId,
    parentId: row.parentId,
    name: row.title ?? row.filename ?? '',
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
  };
}

function toDocument(row: DocumentRow): DocumentRecord {
  return {
    id: row.id,
    filename: row.filename ?? row.title ?? '',
    fileType: row.fileType,
    parentId: row.parentId,
    description: row.description,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
  };
}

export async function createFolder(
  userId: string,
  name: string,
  parentId: string | null,
): Promise<FolderRecord> {
  const rows = await db
    .insert(documents)
    .values({
      userId,
      parentId,
      title: name,
      filename: name,
      fileType: FOLDER_FILE_TYPE,
      sourceType: 'api',
      source: '',
      totalCharCount: 0,
      totalLineCount: 0,
    })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new Error('folder insert returned no row');
  return toFolder(row);
}

/** A folder owned by `userId`, or null when it is missing, foreign, or not a folder. */
export async function findFolder(id: string, userId: string): Promise<FolderRecord | null> {
  const rows = await db
    .select()
    .from(documents)
    .where(and(live, eq(documents.id, id), eq(documents.userId, userId), eq(documents.fileType, FOLDER_FILE_TYPE)))
    .limit(1);

  const row = rows[0];
  return row === undefined ? null : toFolder(row);
}

export async function listChildren(userId: string, parentId: string | null): Promise<ContentsRecord> {
  const rows = await db
    .select()
    .from(documents)
    .where(
      and(
        live,
        eq(documents.userId, userId),
        parentId === null ? isNull(documents.parentId) : eq(documents.parentId, parentId),
      ),
    )
    .orderBy(desc(documents.createdAt));

  const folders: FolderRecord[] = [];
  const docs: DocumentRecord[] = [];
  for (const row of rows) {
    if (row.fileType === FOLDER_FILE_TYPE) folders.push(toFolder(row));
    else docs.push(toDocument(row));
  }
  return { folders, documents: docs };
}

/** Every non-folder document the user owns, newest first. */
export async function listDocuments(userId: string): Promise<DocumentRecord[]> {
  const rows = await db
    .select()
    .from(documents)
    .where(and(live, eq(documents.userId, userId), notFolder))
    .orderBy(desc(documents.createdAt));
  return rows.map(toDocument);
}

/** A document owned by `userId`, or null when it is missing, foreign, or a folder. */
export async function findDocument(id: string, userId: string): Promise<DocumentRecord | null> {
  const rows = await db
    .select()
    .from(documents)
    .where(and(live, eq(documents.id, id), eq(documents.userId, userId), notFolder))
    .limit(1);

  const row = rows[0];
  return row === undefined ? null : toDocument(row);
}

export async function renameFolder(
  id: string,
  userId: string,
  name: string,
): Promise<FolderRecord | null> {
  const rows = await db
    .update(documents)
    .set({ title: name, filename: name, updatedAt: new Date() })
    .where(and(live, eq(documents.id, id), eq(documents.userId, userId), eq(documents.fileType, FOLDER_FILE_TYPE)))
    .returning();

  const row = rows[0];
  return row === undefined ? null : toFolder(row);
}

export async function update(
  id: string,
  userId: string,
  fields: DocumentUpdates,
): Promise<DocumentRecord | null> {
  const rows = await db
    .update(documents)
    .set({ ...fields, updatedAt: new Date() })
    .where(and(live, eq(documents.id, id), eq(documents.userId, userId), notFolder))
    .returning();

  const row = rows[0];
  return row === undefined ? null : toDocument(row);
}

export async function remove(id: string, userId: string): Promise<boolean> {
  const rows = await db
    .delete(documents)
    .where(and(eq(documents.id, id), eq(documents.userId, userId)))
    .returning({ id: documents.id });
  return rows.length > 0;
}

/** `folderId` plus every descendant id (folders and documents), breadth-first. */
export async function getSubtreeIds(folderId: string, userId: string): Promise<string[]> {
  const result: string[] = [folderId];
  let frontier: string[] = [folderId];

  while (frontier.length > 0) {
    const rows = await db
      .select({ id: documents.id })
      .from(documents)
      .where(and(live, eq(documents.userId, userId), inArray(documents.parentId, frontier)));

    frontier = rows.map((row) => row.id);
    result.push(...frontier);
  }

  return result;
}

export async function deleteMany(ids: string[], userId: string): Promise<void> {
  if (ids.length === 0) return;
  await db.delete(documents).where(and(eq(documents.userId, userId), inArray(documents.id, ids)));
}
