import { logger } from '@mera/config';
import { ApiError } from '../../common/errors';
import * as repository from './repository';
import { UPDATE_ALLOWED_FIELDS } from './types';
import type { ContentsRecord, DocumentRecord, DocumentUpdates, FolderRecord } from './types';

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

/** Removes the folder and every descendant (folders and documents) in one go. */
export async function deleteFolder(folderId: string, userId: string): Promise<boolean> {
  const folder = await repository.findFolder(folderId, userId);
  if (folder === null) return false;

  const ids = await repository.getSubtreeIds(folderId, userId);
  await repository.deleteMany(ids, userId);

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
  const removed = await repository.remove(documentId, userId);
  if (removed) {
    logger.info({ userId, documentId }, 'deleted document');
  }
  return removed;
}
