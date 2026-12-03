import { and, desc, eq, isNull } from 'drizzle-orm';
import { db } from '../../db/client';
import { documents } from './model';
import type { DocumentRow } from './model';
import type { Document, DocumentUpdates } from './types';

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function toWire(row: DocumentRow): Document {
  return {
    id: row.id,
    projectId: row.projectId,
    userId: row.userId,
    filename: row.filename,
    filePath: row.filePath,
    fileType: row.fileType,
    fileSize: row.fileSize,
    parentId: row.parentId,
    contentHash: row.contentHash,
    embeddingStatus: row.embeddingStatus,
    embeddingError: row.embeddingError,
    scope: row.scope,
    ownerId: row.ownerId,
    ownerType: row.ownerType,
    storedFilename: row.storedFilename,
    chunkCount: row.chunkCount,
    pageCount: row.pageCount,
    summary: row.summary,
    summaryStatus: row.summaryStatus,
    description: row.description,
    tags: row.tags,
    ocrFilePath: row.ocrFilePath,
    ocrStatus: row.ocrStatus,
    isScanned: row.isScanned,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    metadata: (row.metadata as Record<string, unknown> | null) ?? null,
  };
}

export async function listByUser(userId: string, scope?: string): Promise<Document[]> {
  const where =
    scope === undefined
      ? eq(documents.userId, userId)
      : and(eq(documents.userId, userId), eq(documents.scope, scope));

  const rows = await db.select().from(documents).where(where).orderBy(desc(documents.createdAt));
  return rows.map(toWire);
}

export async function listByParent(userId: string, parentId: string | null): Promise<Document[]> {
  const rows = await db
    .select()
    .from(documents)
    .where(
      and(
        eq(documents.userId, userId),
        parentId === null ? isNull(documents.parentId) : eq(documents.parentId, parentId),
      ),
    )
    .orderBy(desc(documents.createdAt));
  return rows.map(toWire);
}

export async function findById(id: string): Promise<Document | null> {
  const rows = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
  const row = rows[0];
  return row === undefined ? null : toWire(row);
}

export async function update(
  id: string,
  userId: string,
  fields: DocumentUpdates,
): Promise<Document | null> {
  const rows = await db
    .update(documents)
    .set({ ...fields, updatedAt: new Date() })
    .where(and(eq(documents.id, id), eq(documents.userId, userId)))
    .returning();

  const row = rows[0];
  return row === undefined ? null : toWire(row);
}

export interface DeletedDocument {
  filePath: string | null;
  ocrFilePath: string | null;
  ownerId: string;
}

/** Returns the storage references that have to be cleaned up, or null. */
export async function remove(id: string, userId: string): Promise<DeletedDocument | null> {
  const rows = await db
    .delete(documents)
    .where(and(eq(documents.id, id), eq(documents.userId, userId)))
    .returning({
      filePath: documents.filePath,
      ocrFilePath: documents.ocrFilePath,
      ownerId: documents.ownerId,
    });

  const row = rows[0];
  return row === undefined ? null : row;
}
