import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import {
  asyncTasks,
  chunks,
  documentChunks,
  documents,
  embeddings,
  files,
  globalFiles,
} from '@mera/db';
import { db } from '../../db/client';
import { FOLDER_FILE_TYPE } from './types';
import type { ContentsRecord, DocumentRecord, DocumentUpdates, FolderRecord } from './types';

type DocumentRow = typeof documents.$inferSelect;
type FileRow = typeof files.$inferSelect;

/** Soft-deleted rows are treated as gone; a NULL `isDeleted` counts as live. */
const live = sql`${documents.isDeleted} IS NOT TRUE`;
const notFolder = sql`${documents.fileType} <> ${FOLDER_FILE_TYPE}`;

function iso(value: Date | null): string | null {
  return value === null ? null : value.toISOString();
}

function asString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function asNumber(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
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

/**
 * Pipeline state rides on `metadata` (set by the upload and pipeline), so the
 * wire fields the UI polls (`embeddingStatus`, `pageCount`, `fileSize`) come back
 * without an extra join.
 */
function toDocument(row: DocumentRow): DocumentRecord {
  const metadata = (row.metadata as Record<string, unknown> | null) ?? null;
  const pages = (row.pages as unknown[] | null) ?? null;

  return {
    id: row.id,
    filename: row.filename ?? row.title ?? '',
    fileType: row.fileType,
    parentId: row.parentId,
    description: row.description,
    createdAt: iso(row.createdAt),
    updatedAt: iso(row.updatedAt),
    metadata,
    fileSize: asNumber(metadata?.fileSize),
    pageCount: pages === null ? null : pages.length,
    chunkCount: asNumber(metadata?.chunkCount),
    embeddingStatus: asString(metadata?.embeddingStatus),
    embeddingError: asString(metadata?.embeddingError),
    ocrStatus: asString(metadata?.ocrStatus),
    isScanned: metadata?.isScanned === true,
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

/** Storage key and file hash for a document, so its object can be reclaimed on delete. */
export interface DocumentAssets {
  fileHash: string | null;
  fileId: string | null;
  fileType: string;
  filename: string | null;
  source: string;
}

export async function findAssets(
  documentIds: string[],
  userId: string,
): Promise<DocumentAssets[]> {
  if (documentIds.length === 0) return [];
  return db
    .select({
      source: documents.source,
      fileId: documents.fileId,
      fileHash: files.fileHash,
      fileType: documents.fileType,
      filename: documents.filename,
    })
    .from(documents)
    .leftJoin(files, eq(files.id, documents.fileId))
    .where(and(eq(documents.userId, userId), inArray(documents.id, documentIds)));
}

export async function listChunkIds(documentIds: string[], userId: string): Promise<string[]> {
  if (documentIds.length === 0) return [];
  const rows = await db
    .select({ chunkId: documentChunks.chunkId })
    .from(documentChunks)
    .where(and(eq(documentChunks.userId, userId), inArray(documentChunks.documentId, documentIds)));
  return rows.map((row) => row.chunkId);
}

export async function deleteChunks(ids: string[], userId: string): Promise<void> {
  if (ids.length === 0) return;
  // Embeddings and document_chunks cascade from the chunk rows.
  await db.delete(chunks).where(and(eq(chunks.userId, userId), inArray(chunks.id, ids)));
}

export async function deleteFileRows(fileIds: string[], userId: string): Promise<void> {
  if (fileIds.length === 0) return;
  await db.delete(files).where(and(eq(files.userId, userId), inArray(files.id, fileIds)));
}

export interface GlobalFileRecord {
  fileType: string;
  hashId: string;
  size: number;
  url: string;
}

export async function findGlobalFile(hashId: string): Promise<GlobalFileRecord | null> {
  const rows = await db
    .select({
      hashId: globalFiles.hashId,
      fileType: globalFiles.fileType,
      size: globalFiles.size,
      url: globalFiles.url,
    })
    .from(globalFiles)
    .where(eq(globalFiles.hashId, hashId))
    .limit(1);
  return rows[0] ?? null;
}

export interface UpsertGlobalFileInput {
  creator: string;
  fileType: string;
  hashId: string;
  size: number;
  url: string;
}

export async function upsertGlobalFile(input: UpsertGlobalFileInput): Promise<void> {
  await db
    .insert(globalFiles)
    .values(input)
    .onConflictDoUpdate({
      target: globalFiles.hashId,
      set: { accessedAt: new Date(), url: input.url, size: input.size, fileType: input.fileType },
    });
}

export interface StoredFileInput {
  fileHash: string;
  fileType: string;
  name: string;
  parentId: string | null;
  size: number;
  url: string;
  userId: string;
}

export async function createFile(input: StoredFileInput): Promise<string> {
  const rows = await db.insert(files).values(input).returning({ id: files.id });
  const row = rows[0];
  if (row === undefined) throw new Error('file insert returned no row');
  return row.id;
}

export async function countFilesByHash(fileHash: string): Promise<number> {
  const rows = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(files)
    .where(eq(files.fileHash, fileHash));
  return rows[0]?.total ?? 0;
}

export interface FileInfo {
  fileType: string;
  id: string;
  name: string;
  size: number;
  url: string;
}

export async function findFileById(id: string, userId: string): Promise<FileInfo | null> {
  const rows = await db
    .select({
      id: files.id,
      name: files.name,
      url: files.url,
      size: files.size,
      fileType: files.fileType,
    })
    .from(files)
    .where(and(eq(files.id, id), eq(files.userId, userId)))
    .limit(1);
  return rows[0] ?? null;
}

export async function deleteGlobalFile(hashId: string): Promise<void> {
  await db.delete(globalFiles).where(eq(globalFiles.hashId, hashId));
}

export interface NewDocumentInput {
  fileId: string;
  fileType: string;
  filename: string;
  metadata: Record<string, unknown>;
  parentId: string | null;
  source: string;
  title: string;
  userId: string;
}

export async function createDocument(input: NewDocumentInput): Promise<DocumentRecord> {
  const rows = await db
    .insert(documents)
    .values({
      userId: input.userId,
      parentId: input.parentId,
      title: input.title,
      filename: input.filename,
      fileType: input.fileType,
      sourceType: 'file',
      source: input.source,
      fileId: input.fileId,
      metadata: input.metadata,
      pages: [],
      totalCharCount: 0,
      totalLineCount: 0,
    })
    .returning();

  const row = rows[0];
  if (row === undefined) throw new Error('document insert returned no row');
  return toDocument(row);
}

export async function saveParsedContent(
  documentId: string,
  userId: string,
  data: { content: string; pages: unknown[]; totalCharCount: number; totalLineCount: number },
): Promise<void> {
  await db
    .update(documents)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
}

/** Read-modify-write of `documents.metadata`, used to track pipeline status. */
export async function mergeDocumentMetadata(
  documentId: string,
  userId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  const rows = await db
    .select({ metadata: documents.metadata })
    .from(documents)
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)))
    .limit(1);

  const current = (rows[0]?.metadata as Record<string, unknown> | null) ?? {};
  await db
    .update(documents)
    .set({ metadata: { ...current, ...patch }, updatedAt: new Date() })
    .where(and(eq(documents.id, documentId), eq(documents.userId, userId)));
}

export async function insertChunks(
  userId: string,
  documentId: string,
  items: { index: number; text: string }[],
): Promise<{ id: string; text: string | null }[]> {
  if (items.length === 0) return [];

  const rows = await db
    .insert(chunks)
    .values(
      items.map((item) => ({
        userId,
        text: item.text,
        index: item.index,
        type: 'DocumentChunk',
      })),
    )
    .returning({ id: chunks.id, text: chunks.text });

  await db
    .insert(documentChunks)
    .values(rows.map((row) => ({ documentId, chunkId: row.id, userId })));

  return rows;
}

export async function listChunkTexts(
  documentId: string,
  userId: string,
): Promise<{ id: string; text: string | null }[]> {
  return db
    .select({ id: chunks.id, text: chunks.text })
    .from(chunks)
    .innerJoin(documentChunks, eq(documentChunks.chunkId, chunks.id))
    .where(and(eq(documentChunks.documentId, documentId), eq(chunks.userId, userId)))
    .orderBy(chunks.index);
}

export async function insertEmbeddings(
  userId: string,
  model: string,
  rows: { chunkId: string; vector: number[] }[],
): Promise<void> {
  if (rows.length === 0) return;
  await db.insert(embeddings).values(
    rows.map((row) => ({
      userId,
      model,
      chunkId: row.chunkId,
      embeddings: row.vector,
    })),
  );
}

export interface ChunkSearchResult {
  chunkId: string;
  documentId: string;
  filename: string;
  pageIndex: number | null;
  text: string;
  distance: number;
}

export interface ChunkSearchOptions {
  documentIds?: string[];
  topK: number;
}

/**
 * Cosine-nearest chunks for `embedding`, scoped to the owner and optionally to a
 * set of documents. pgvector's `<=>` returns the cosine distance (lower is
 * closer), which is what the query orders by.
 */
export async function searchChunks(
  userId: string,
  embedding: number[],
  options: ChunkSearchOptions,
): Promise<ChunkSearchResult[]> {
  const vector = `[${embedding.join(',')}]`;
  const distance = sql<number>`${embeddings.embeddings} <=> ${vector}::vector`;

  const conditions: SQL[] = [
    eq(chunks.userId, userId),
    sql`${embeddings.embeddings} IS NOT NULL`,
    sql`${chunks.text} IS NOT NULL`,
    sql`${documents.isDeleted} IS NOT TRUE`,
  ];
  if (options.documentIds !== undefined && options.documentIds.length > 0) {
    conditions.push(inArray(documentChunks.documentId, options.documentIds));
  }

  const rows = await db
    .select({
      chunkId: chunks.id,
      documentId: documentChunks.documentId,
      filename: documents.filename,
      pageIndex: documentChunks.pageIndex,
      text: chunks.text,
      distance,
    })
    .from(embeddings)
    .innerJoin(chunks, eq(chunks.id, embeddings.chunkId))
    .innerJoin(documentChunks, eq(documentChunks.chunkId, chunks.id))
    .innerJoin(documents, eq(documents.id, documentChunks.documentId))
    .where(and(...conditions))
    .orderBy(distance)
    .limit(options.topK);

  return rows
    .filter((row) => typeof row.distance === 'number' && row.text !== null)
    .map((row) => ({
      chunkId: row.chunkId,
      documentId: row.documentId,
      filename: row.filename ?? '',
      pageIndex: row.pageIndex,
      text: row.text ?? '',
      distance: row.distance,
    }));
}

export async function createTask(userId: string, type: string, status: string): Promise<string> {
  const rows = await db
    .insert(asyncTasks)
    .values({ userId, type, status })
    .returning({ id: asyncTasks.id });
  const row = rows[0];
  if (row === undefined) throw new Error('task insert returned no row');
  return row.id;
}

export async function updateTask(
  taskId: string,
  patch: { duration?: number; error?: unknown; status?: string },
): Promise<void> {
  await db.update(asyncTasks).set(patch).where(eq(asyncTasks.id, taskId));
}

export async function setFileTasks(
  fileId: string,
  patch: { chunkTaskId?: string; embeddingTaskId?: string },
): Promise<void> {
  await db.update(files).set(patch).where(eq(files.id, fileId));
}

export type { FileRow };
