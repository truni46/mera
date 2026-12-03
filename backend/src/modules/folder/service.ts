import { ApiError } from '../../common/errors';
import { logger } from '../../config/logger';
import { deleteDocument, listDocuments } from '../document/service';
import * as repository from './repository';
import type { FolderRecord } from './types';

export async function createFolder(
  userId: string,
  name: string,
  parentId?: string | null,
): Promise<FolderRecord> {
  const folderName = name.trim();
  if (folderName.length === 0) {
    throw new ApiError(400, 'Folder name cannot be empty');
  }

  const parent = parentId ?? null;
  if (parent !== null) {
    const parentFolder = await repository.findById(parent);
    if (parentFolder === null || parentFolder.userId !== userId) {
      throw new ApiError(400, 'Parent folder not found');
    }
  }

  const siblings = await repository.listByParent(userId, parent);
  if (siblings.some((f) => f.name.toLowerCase() === folderName.toLowerCase())) {
    throw new ApiError(400, 'A folder with this name already exists');
  }

  return repository.create(userId, folderName, parent);
}

export async function getFolderById(
  folderId: string,
  userId: string,
): Promise<FolderRecord | null> {
  const folder = await repository.findById(folderId);
  if (folder === null || folder.userId !== userId) return null;
  return folder;
}

export async function getContents(
  userId: string,
  parentId: string | null,
): Promise<{ folders: FolderRecord[]; documents: Awaited<ReturnType<typeof listDocuments>> }> {
  const [folders, documents] = await Promise.all([
    repository.listByParent(userId, parentId),
    listDocuments(userId, undefined, parentId ?? undefined),
  ]);
  return { folders, documents };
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

  const folder = await repository.findById(folderId);
  if (folder === null || folder.userId !== userId) return null;

  const siblings = await repository.listByParent(userId, folder.parentId ?? null);
  const clash = siblings.some(
    (f) => f.id !== folderId && f.name.toLowerCase() === folderName.toLowerCase(),
  );
  if (clash) {
    throw new ApiError(400, 'A folder with this name already exists');
  }

  const renamed = await repository.rename(folderId, userId, folderName);
  if (renamed !== null) {
    logger.info({ userId, folderId }, 'renamed folder');
  }
  return renamed;
}

/**
 * Removes the folder, every descendant folder, and every document inside them.
 * A document that fails to delete is logged and the walk continues, matching
 * the Python service.
 */
export async function deleteFolder(
  folderId: string,
  userId: string,
  token: string,
): Promise<boolean> {
  const folder = await repository.findById(folderId);
  if (folder === null || folder.userId !== userId) return false;

  const folderIds = await repository.getAllDescendants(folderId, userId);

  const documentLists = await Promise.all(
    folderIds.map((id) => listDocuments(userId, undefined, id)),
  );
  const documentIds = documentLists.flat().map((doc) => doc.id);

  const outcomes = await Promise.allSettled(
    documentIds.map((id) => deleteDocument(id, userId, token)),
  );
  let deleted = 0;
  outcomes.forEach((outcome, index) => {
    if (outcome.status === 'rejected') {
      logger.error(
        { documentId: documentIds[index], err: outcome.reason },
        'deleteFolder failed deleting a document',
      );
    } else if (outcome.value) {
      deleted += 1;
    }
  });

  await repository.deleteMany(folderIds, userId);
  logger.info(
    { userId, folderId, folders: folderIds.length, documents: deleted },
    'deleted folder subtree',
  );
  return true;
}
