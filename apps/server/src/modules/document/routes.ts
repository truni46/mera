import { Router } from 'express';
import { asyncHandler } from '../../common/errors';
import { requireAuth } from '../../common/deps';
import { getOne, list, patch, remove } from './controller';

/**
 * Reads and metadata edits only. Upload, file/OCR serving, retry and delete are
 * still served by the Python service.
 */
export const documentRoutes = Router();

documentRoutes.use(requireAuth);
documentRoutes.get('/documents', asyncHandler(list));
documentRoutes.get('/documents/:documentId', asyncHandler(getOne));
documentRoutes.patch('/documents/:documentId', asyncHandler(patch));
documentRoutes.delete('/documents/:documentId', asyncHandler(remove));
