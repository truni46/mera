import { createHash } from 'node:crypto';
import { logger } from '@mera/config';
import {
  countFilesByHash,
  createDocument as insertDocument,
  createFile,
  createFolder as insertFolder,
  deleteChunks,
  deleteFileRows,
  deleteGlobalFile,
  deleteMany,
  findAssets,
  findDocument,
  findFolder,
  findGlobalFile,
  getSubtreeIds,
  listChildren,
  listChunkIds,
  listDocuments as listDocumentRows,
  removeDocument,
  renameFolder as renameFolderRow,
  updateDocument as updateDocumentRow,
  upsertGlobalFile,
  type Database,
  type DocumentAssets,
  type DocumentUpdates,
} from '@mera/db';
import type { DocumentItem, Folder, FolderContents } from '@mera/types';
import { ApiError } from '../../common/errors';
import { getStorage, objectKey } from '../../common/storage';
import { triggerChunking } from './trigger';

const DEFAULT_MIME = 'application/octet-stream';

/** Document fields a partial update may change; every other key is dropped. */
const UPDATE_ALLOWED_FIELDS = ['title', 'filename', 'description'] as const;

export interface UploadedFile {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}

export interface UploadOptions {
  parentId: string | null;
}

export async function createFolder(
  db: Database,
  userId: string,
  name: string,
  parentId: string | null = null,
): Promise<Folder> {
  const folderName = name.trim();
  if (folderName.length === 0) {
    throw new ApiError(400, 'Folder name cannot be empty');
  }

  const parent = parentId ?? null;
  if (parent !== null) {
    const parentFolder = await findFolder(db, parent, userId);
    if (parentFolder === null) {
      throw new ApiError(400, 'Parent folder not found');
    }
  }

  const siblings = await listChildren(db, userId, parent);
  if (siblings.folders.some((f) => f.name.toLowerCase() === folderName.toLowerCase())) {
    throw new ApiError(400, 'A folder with this name already exists');
  }

  return insertFolder(db, userId, folderName, parent);
}

export async function getFolder(
  db: Database,
  folderId: string,
  userId: string,
): Promise<Folder | null> {
  return findFolder(db, folderId, userId);
}

export async function getContents(
  db: Database,
  userId: string,
  parentId: string | null,
): Promise<FolderContents> {
  return listChildren(db, userId, parentId);
}

export async function renameFolder(
  db: Database,
  folderId: string,
  userId: string,
  name: string,
): Promise<Folder | null> {
  const folderName = name.trim();
  if (folderName.length === 0) {
    throw new ApiError(400, 'Folder name cannot be empty');
  }

  const folder = await findFolder(db, folderId, userId);
  if (folder === null) return null;

  const siblings = await listChildren(db, userId, folder.parentId ?? null);
  const clash = siblings.folders.some(
    (f) => f.id !== folderId && f.name.toLowerCase() === folderName.toLowerCase(),
  );
  if (clash) {
    throw new ApiError(400, 'A folder with this name already exists');
  }

  const renamed = await renameFolderRow(db, folderId, userId, folderName);
  if (renamed !== null) {
    logger.info({ userId, folderId }, 'renamed folder');
  }
  return renamed;
}

/** Deletes an object only when no other file row still references the same content hash. */
async function reclaimObjects(db: Database, assets: DocumentAssets[]): Promise<void> {
  const storage = getStorage();

  for (const asset of assets) {
    if (asset.source === '') continue;
    if (asset.fileHash !== null && (await countFilesByHash(db, asset.fileHash)) > 0) continue;

    await storage
      .delete(asset.source)
      .catch((error) => logger.error({ err: error, source: asset.source }, 'failed to delete object'));
    if (asset.fileHash !== null) await deleteGlobalFile(db, asset.fileHash).catch(() => undefined);
  }
}

/** Removes the folder and every descendant (folders and documents) in one go. */
export async function deleteFolder(
  db: Database,
  folderId: string,
  userId: string,
): Promise<boolean> {
  const folder = await findFolder(db, folderId, userId);
  if (folder === null) return false;

  const ids = await getSubtreeIds(db, folderId, userId);
  const assets = await findAssets(db, ids, userId);
  await deleteChunks(db, await listChunkIds(db, ids, userId), userId);
  await deleteFileRows(
    db,
    assets.flatMap((asset) => (asset.fileId === null ? [] : [asset.fileId])),
    userId,
  );
  await deleteMany(db, ids, userId);
  await reclaimObjects(db, assets);

  logger.info({ userId, folderId, nodes: ids.length }, 'deleted folder subtree');
  return true;
}

export async function listDocuments(db: Database, userId: string): Promise<DocumentItem[]> {
  return listDocumentRows(db, userId);
}

export async function getDocument(
  db: Database,
  documentId: string,
  userId: string,
): Promise<DocumentItem | null> {
  return findDocument(db, documentId, userId);
}

/** Keeps only the allowed fields, so a partial PATCH cannot blank the rest of the row. */
export async function updateDocument(
  db: Database,
  documentId: string,
  userId: string,
  fields: DocumentUpdates,
): Promise<DocumentItem | null> {
  const owned = await findDocument(db, documentId, userId);
  if (owned === null) return null;

  const allowed: DocumentUpdates = {};
  for (const key of UPDATE_ALLOWED_FIELDS) {
    const value = fields[key];
    if (value !== undefined) allowed[key] = value;
  }

  if (Object.keys(allowed).length === 0) return owned;
  return updateDocumentRow(db, documentId, userId, allowed);
}

export async function deleteDocument(
  db: Database,
  documentId: string,
  userId: string,
): Promise<boolean> {
  const assets = await findAssets(db, [documentId], userId);
  await deleteChunks(db, await listChunkIds(db, [documentId], userId), userId);

  const removed = await removeDocument(db, documentId, userId);
  if (!removed) return false;

  await deleteFileRows(
    db,
    assets.flatMap((asset) => (asset.fileId === null ? [] : [asset.fileId])),
    userId,
  );
  await reclaimObjects(db, assets);

  logger.info({ userId, documentId }, 'deleted document');
  return true;
}

/**
 * Stores each upload once (content-addressed by sha256), records the `files` row
 * and a `documents` row, then hands the parse -> chunk -> embed pipeline off to the
 * background. Returns the documents as soon as they exist, so the UI can poll.
 */
export async function uploadDocuments(
  db: Database,
  userId: string,
  files: UploadedFile[],
  options: UploadOptions,
): Promise<DocumentItem[]> {
  const storage = getStorage();
  const created: DocumentItem[] = [];

  for (const file of files) {
    const fileType = file.mimetype || DEFAULT_MIME;
    const hashId = createHash('sha256').update(file.buffer).digest('hex');
    const key = objectKey(hashId, file.originalname);

    const existing = await findGlobalFile(db, hashId);
    const reusable = existing !== null && existing.url === key && (await storage.exists(key));
    if (!reusable) {
      await storage.put(key, file.buffer, file.mimetype || undefined);
      await upsertGlobalFile(db, {
        creator: userId,
        fileType,
        hashId,
        size: file.size,
        url: key,
      });
    }

    const fileId = await createFile(db, {
      userId,
      fileType,
      fileHash: hashId,
      name: file.originalname,
      size: file.size,
      url: key,
      parentId: options.parentId,
    });

    const document = await insertDocument(db, {
      userId,
      parentId: options.parentId,
      title: file.originalname,
      filename: file.originalname,
      fileType,
      source: key,
      fileId,
      metadata: { fileSize: file.size, mimeType: file.mimetype, embeddingStatus: 'pending' },
    });
    created.push(document);

    // Fire-and-forget: the async router picks the job up and records its own failures.
    void triggerChunking(db, { documentId: document.id, fileId, userId }).catch((error) => {
      logger.error({ err: error, documentId: document.id }, 'failed to queue knowledge pipeline');
    });
  }

  return created;
}

export interface DocumentFile {
  buffer: Buffer;
  contentType: string;
  filename: string;
}

export async function getDocumentFile(
  db: Database,
  documentId: string,
  userId: string,
): Promise<DocumentFile | null> {
  const [asset] = await findAssets(db, [documentId], userId);
  if (asset === undefined || asset.source === '') return null;

  const buffer = await getStorage().get(asset.source);
  return {
    buffer,
    contentType: asset.fileType || DEFAULT_MIME,
    filename: asset.filename ?? '',
  };
}
