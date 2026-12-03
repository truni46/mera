import type { Request, Response } from 'express';
import { ApiError } from '../../common/errors';
import { currentUser } from '../../common/deps';
import { pathParam } from '../../common/params';
import { createBody, renameBody } from './types';
import { createFolder, deleteFolder, getContents, getFolderById, renameFolder } from './service';

export async function create(req: Request, res: Response): Promise<void> {
  const parsed = createBody.safeParse(req.body ?? {});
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

export async function contents(req: Request, res: Response): Promise<void> {
  const userId = currentUser(req).id;
  const parentId = typeof req.query.parentId === 'string' ? req.query.parentId : null;

  if (parentId !== null) {
    const folder = await getFolderById(parentId, userId);
    if (folder === null) {
      throw new ApiError(404, 'Folder not found');
    }
  }

  res.json(await getContents(userId, parentId));
}

export async function rename(req: Request, res: Response): Promise<void> {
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

export async function remove(req: Request, res: Response): Promise<void> {
  const token = (req.headers.authorization ?? '').slice('Bearer '.length);
  const deleted = await deleteFolder(pathParam(req, 'folderId'), currentUser(req).id, token);
  if (!deleted) {
    throw new ApiError(404, 'Folder not found');
  }
  res.json({ status: 'success' });
}
