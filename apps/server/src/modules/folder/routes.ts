import { Router } from 'express';
import { asyncHandler } from '../../common/errors';
import { requireAuth } from '../../common/deps';
import { contents, create, remove, rename } from './controller';

/**
 * Delete stays with Python for now: it removes the documents inside the subtree,
 * and document deletion is not ported yet.
 */
export const folderRoutes = Router();

folderRoutes.use(requireAuth);
folderRoutes.post('/', asyncHandler(create));
folderRoutes.get('/contents', asyncHandler(contents));
folderRoutes.patch('/:folderId', asyncHandler(rename));
folderRoutes.delete('/:folderId', asyncHandler(remove));
