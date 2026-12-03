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
 * Only the fields the Python repository allowed are kept, and `undefined` ones
 * are dropped, so a partial PATCH cannot blank the rest of the row.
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
