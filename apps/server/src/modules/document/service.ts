import { logger } from '../../config/logger';
import { isR2Key, ocrPathFor, removeLocalFile, r2Storage } from '../../integrations/storage';
import * as repository from './repository';
import { UPDATE_ALLOWED_FIELDS } from './types';
import type { Document, DocumentUpdates } from './types';

export async function listDocuments(
  userId: string,
  scope?: string,
  parentId?: string,
): Promise<Document[]> {
  if (parentId !== undefined) {
    return repository.listByParent(userId, parentId);
  }
  return repository.listByUser(userId, scope);
}

/** Returns `null` when the document does not exist or belongs to someone else. */
export async function getDocument(documentId: string, userId: string): Promise<Document | null> {
  const doc = await repository.findById(documentId);
  if (doc === null) return null;
  if (doc.ownerId === null || doc.ownerId !== userId) return null;
  return doc;
}

/**
 * Only the fields the repository allows are kept, and `undefined` ones are
 * dropped, so a partial PATCH cannot blank the rest of the row.
 */
export async function updateDocument(
  documentId: string,
  userId: string,
  fields: DocumentUpdates,
): Promise<Document | null> {
  const owned = await getDocument(documentId, userId);
  if (owned === null) return null;

  const allowed: DocumentUpdates = {};
  for (const key of UPDATE_ALLOWED_FIELDS) {
    const value = fields[key];
    if (value !== undefined) allowed[key] = value;
  }

  if (Object.keys(allowed).length === 0) return owned;
  return repository.update(documentId, userId, allowed);
}

/**
 * Drop the row, then the stored files. The row goes first so a failure in the
 * storage step cannot leave a document the user believes is gone. Vector
 * cleanup returns with `@mera/rag`.
 */
export async function deleteDocument(documentId: string, userId: string): Promise<boolean> {
  const removed = await repository.remove(documentId, userId);
  if (removed === null) return false;

  await removeStoredFiles(documentId, removed.filePath, removed.ocrFilePath);

  logger.info({ userId, documentId }, 'deleted document');
  return true;
}

async function removeStoredFiles(
  documentId: string,
  filePath: string | null,
  ocrFilePath: string | null,
): Promise<void> {
  if (r2Storage.enabled && isR2Key(filePath)) {
    for (const key of [filePath, ocrFilePath]) {
      if (!isR2Key(key)) continue;
      try {
        await r2Storage.deleteObject(key as string);
      } catch (error) {
        logger.error({ err: error, key }, 'failed to remove r2 object');
      }
    }
    return;
  }

  await removeLocalFile(filePath);
  await removeLocalFile(ocrPathFor(documentId));
}
