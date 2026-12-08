import { createHash } from 'node:crypto';
import { logger } from '@mera/config';
import { ApiError } from '../../common/errors';
import { getStorage, objectKey } from '../../common/storage';
import * as repository from './repository';
import { triggerChunking } from './trigger';
import { UPDATE_ALLOWED_FIELDS } from './types';
import type { ContentsRecord, DocumentRecord, DocumentUpdates, FolderRecord } from './types';

const DEFAULT_MIME = 'application/octet-stream';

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
  userId: string,
  name: string,
  parentId: string | null = null,
): Promise<FolderRecord> {
  const folderName = name.trim();
  if (folderName.length === 0) {
    throw new ApiError(400, 'Folder name cannot be empty');
  }

  const parent = parentId ?? null;
  if (parent !== null) {
    const parentFolder = await repository.findFolder(parent, userId);
    if (parentFolder === null) {
      throw new ApiError(400, 'Parent folder not found');
    }
  }

  const siblings = await repository.listChildren(userId, parent);
  if (siblings.folders.some((f) => f.name.toLowerCase() === folderName.toLowerCase())) {
    throw new ApiError(400, 'A folder with this name already exists');
  }

  return repository.createFolder(userId, folderName, parent);
}

export async function getFolder(folderId: string, userId: string): Promise<FolderRecord | null> {
  return repository.findFolder(folderId, userId);
}

export async function getContents(userId: string, parentId: string | null): Promise<ContentsRecord> {
  return repository.listChildren(userId, parentId);
}

export async function renameFolder(
  folderId: string,
  userId: string,
  name: string,
): Promise<FolderRecord | null> {
  const folderName = name.trim();
  if (folderName.length === 0) {
    throw new ApiError(400, 'Folder name cannot be empty');
  }

  const folder = await repository.findFolder(folderId, userId);
  if (folder === null) return null;

  const siblings = await repository.listChildren(userId, folder.parentId ?? null);
  const clash = siblings.folders.some(
    (f) => f.id !== folderId && f.name.toLowerCase() === folderName.toLowerCase(),
  );
  if (clash) {
    throw new ApiError(400, 'A folder with this name already exists');
  }

  const renamed = await repository.renameFolder(folderId, userId, folderName);
  if (renamed !== null) {
    logger.info({ userId, folderId }, 'renamed folder');
  }
  return renamed;
}

/** Deletes an object only when no other file row still references the same content hash. */
async function reclaimObjects(assets: repository.DocumentAssets[]): Promise<void> {
  const storage = getStorage();

  for (const asset of assets) {
    if (asset.source === '') continue;
    if (asset.fileHash !== null && (await repository.countFilesByHash(asset.fileHash)) > 0) continue;

    await storage
      .delete(asset.source)
      .catch((error) => logger.error({ err: error, source: asset.source }, 'failed to delete object'));
    if (asset.fileHash !== null) await repository.deleteGlobalFile(asset.fileHash).catch(() => undefined);
  }
}

/** Removes the folder and every descendant (folders and documents) in one go. */
export async function deleteFolder(folderId: string, userId: string): Promise<boolean> {
  const folder = await repository.findFolder(folderId, userId);
  if (folder === null) return false;

  const ids = await repository.getSubtreeIds(folderId, userId);
  const assets = await repository.findAssets(ids, userId);
  await repository.deleteChunks(await repository.listChunkIds(ids, userId), userId);
  await repository.deleteFileRows(
    assets.flatMap((asset) => (asset.fileId === null ? [] : [asset.fileId])),
    userId,
  );
  await repository.deleteMany(ids, userId);
  await reclaimObjects(assets);

  logger.info({ userId, folderId, nodes: ids.length }, 'deleted folder subtree');
  return true;
}

export async function listDocuments(userId: string): Promise<DocumentRecord[]> {
  return repository.listDocuments(userId);
}

export async function getDocument(
  documentId: string,
  userId: string,
): Promise<DocumentRecord | null> {
  return repository.findDocument(documentId, userId);
}

/** Keeps only the allowed fields, so a partial PATCH cannot blank the rest of the row. */
export async function updateDocument(
  documentId: string,
  userId: string,
  fields: DocumentUpdates,
): Promise<DocumentRecord | null> {
  const owned = await repository.findDocument(documentId, userId);
  if (owned === null) return null;

  const allowed: DocumentUpdates = {};
  for (const key of UPDATE_ALLOWED_FIELDS) {
    const value = fields[key];
    if (value !== undefined) allowed[key] = value;
  }

  if (Object.keys(allowed).length === 0) return owned;
  return repository.update(documentId, userId, allowed);
}

export async function deleteDocument(documentId: string, userId: string): Promise<boolean> {
  const assets = await repository.findAssets([documentId], userId);
  await repository.deleteChunks(await repository.listChunkIds([documentId], userId), userId);

  const removed = await repository.remove(documentId, userId);
  if (!removed) return false;

  await repository.deleteFileRows(
    assets.flatMap((asset) => (asset.fileId === null ? [] : [asset.fileId])),
    userId,
  );
  await reclaimObjects(assets);

  logger.info({ userId, documentId }, 'deleted document');
  return true;
}

/**
 * Stores each upload once (content-addressed by sha256), records the `files` row
 * and a `documents` row, then hands the parse -> chunk -> embed pipeline off to the
 * background. Returns the documents as soon as they exist, so the UI can poll.
 */
export async function uploadDocuments(
  userId: string,
  files: UploadedFile[],
  options: UploadOptions,
): Promise<DocumentRecord[]> {
  const storage = getStorage();
  const created: DocumentRecord[] = [];

  for (const file of files) {
    const fileType = file.mimetype || DEFAULT_MIME;
    const hashId = createHash('sha256').update(file.buffer).digest('hex');
    const key = objectKey(hashId, file.originalname);

    const existing = await repository.findGlobalFile(hashId);
    const reusable = existing !== null && existing.url === key && (await storage.exists(key));
    if (!reusable) {
      await storage.put(key, file.buffer, file.mimetype || undefined);
      await repository.upsertGlobalFile({
        creator: userId,
        fileType,
        hashId,
        size: file.size,
        url: key,
      });
    }

    const fileId = await repository.createFile({
      userId,
      fileType,
      fileHash: hashId,
      name: file.originalname,
      size: file.size,
      url: key,
      parentId: options.parentId,
    });

    const document = await repository.createDocument({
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
    void triggerChunking({ documentId: document.id, fileId, userId }).catch((error) => {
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
  documentId: string,
  userId: string,
): Promise<DocumentFile | null> {
  const [asset] = await repository.findAssets([documentId], userId);
  if (asset === undefined || asset.source === '') return null;

  const buffer = await getStorage().get(asset.source);
  return {
    buffer,
    contentType: asset.fileType || DEFAULT_MIME,
    filename: asset.filename ?? '',
  };
}
