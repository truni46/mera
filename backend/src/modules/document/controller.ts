import type { Request, Response } from 'express';
import { ApiError } from '../../common/errors';
import { currentUser } from '../../common/deps';
import { pathParam } from '../../common/params';
import { getFolderById } from '../folder/service';
import { listQuery, updateBody } from './types';
import { deleteDocument, getDocument, listDocuments, updateDocument } from './service';

export async function list(req: Request, res: Response): Promise<void> {
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) {
    throw new ApiError(422, 'Invalid query');
  }

  const userId = currentUser(req).id;
  const { scope, parentId } = parsed.data;

  // The folder check lives here rather than in the service to keep the
  // document and folder services from importing each other, same as Python.
  if (parentId !== undefined) {
    const folder = await getFolderById(parentId, userId);
    if (folder === null) {
      throw new ApiError(404, 'Folder not found');
    }
  }

  res.json(await listDocuments(userId, scope, parentId));
}

export async function getOne(req: Request, res: Response): Promise<void> {
  const doc = await getDocument(pathParam(req, 'documentId'), currentUser(req).id);
  if (doc === null) {
    throw new ApiError(404, 'Document not found');
  }
  res.json(doc);
}

export async function patch(req: Request, res: Response): Promise<void> {
  const parsed = updateBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new ApiError(422, 'Invalid payload');
  }

  const updated = await updateDocument(
    pathParam(req, 'documentId'),
    currentUser(req).id,
    parsed.data,
  );
  if (updated === null) {
    throw new ApiError(404, 'Document not found');
  }
  res.json(updated);
}

export async function remove(req: Request, res: Response): Promise<void> {
  const token = (req.headers.authorization ?? '').slice('Bearer '.length);
  const deleted = await deleteDocument(pathParam(req, 'documentId'), currentUser(req).id, token);
  if (!deleted) {
    throw new ApiError(404, 'Document not found');
  }
  res.json({ status: 'success' });
}
