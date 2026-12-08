import type { Request, Response } from 'express';
import { ApiError } from '../../common/errors';
import { currentUser } from '../../common/deps';
import { pathParam } from '../../common/params';
import { createFolderBody, listQuery, renameBody, updateBody } from './types';
import {
  createFolder,
  deleteDocument,
  deleteFolder,
  getContents,
  getDocument,
  getFolder,
  listDocuments,
  renameFolder,
  updateDocument,
} from './service';

export async function folderCreate(req: Request, res: Response): Promise<void> {
  const parsed = createFolderBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new ApiError(422, 'Invalid payload');
  }

  const created = await createFolder(
    currentUser(req).id,
    parsed.data.name,
    parsed.data.parentId ?? null,
  );
  res.json(created);
}

export async function folderContents(req: Request, res: Response): Promise<void> {
  const userId = currentUser(req).id;
  const parentId = typeof req.query.parentId === 'string' ? req.query.parentId : null;

  if (parentId !== null) {
    const folder = await getFolder(parentId, userId);
    if (folder === null) {
      throw new ApiError(404, 'Folder not found');
    }
  }

  res.json(await getContents(userId, parentId));
}

export async function folderRename(req: Request, res: Response): Promise<void> {
  const parsed = renameBody.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new ApiError(422, 'Invalid payload');
  }

  const renamed = await renameFolder(
    pathParam(req, 'folderId'),
    currentUser(req).id,
    parsed.data.name,
  );
  if (renamed === null) {
    throw new ApiError(404, 'Folder not found');
  }
  res.json(renamed);
}

export async function folderRemove(req: Request, res: Response): Promise<void> {
  const deleted = await deleteFolder(pathParam(req, 'folderId'), currentUser(req).id);
  if (!deleted) {
    throw new ApiError(404, 'Folder not found');
  }
  res.json({ status: 'success' });
}

export async function documentList(req: Request, res: Response): Promise<void> {
  const parsed = listQuery.safeParse(req.query);
  if (!parsed.success) {
    throw new ApiError(422, 'Invalid query');
  }

  const userId = currentUser(req).id;
  const { parentId } = parsed.data;

  if (parentId !== undefined) {
    const folder = await getFolder(parentId, userId);
    if (folder === null) {
      throw new ApiError(404, 'Folder not found');
    }
    res.json((await getContents(userId, parentId)).documents);
    return;
  }

  res.json(await listDocuments(userId));
}

export async function documentGet(req: Request, res: Response): Promise<void> {
  const doc = await getDocument(pathParam(req, 'documentId'), currentUser(req).id);
  if (doc === null) {
    throw new ApiError(404, 'Document not found');
  }
  res.json(doc);
}

export async function documentPatch(req: Request, res: Response): Promise<void> {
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

export async function documentRemove(req: Request, res: Response): Promise<void> {
  const deleted = await deleteDocument(pathParam(req, 'documentId'), currentUser(req).id);
  if (!deleted) {
    throw new ApiError(404, 'Document not found');
  }
  res.json({ status: 'success' });
}
