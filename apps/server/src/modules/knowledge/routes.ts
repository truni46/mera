import { Router } from 'express';
import { asyncHandler } from '../../common/errors';
import { requireAuth } from '../../common/deps';
import {
  documentFile,
  documentGet,
  documentList,
  documentOcr,
  documentPatch,
  documentRemove,
  documentSearch,
  documentUpload,
  folderContents,
  folderCreate,
  folderRemove,
  folderRename,
} from './controller';
import { uploadMiddleware } from './upload';

/**
 * `knowledge` capability: the folder/document tree (folders are `documents`
 * rows with `fileType = 'custom/folder'`) plus the flat documents list.
 * Mounted at `/knowledge`.
 */
export const knowledgeRoutes = Router();

knowledgeRoutes.use(requireAuth);
knowledgeRoutes.post('/folders', asyncHandler(folderCreate));
knowledgeRoutes.get('/folders/contents', asyncHandler(folderContents));
knowledgeRoutes.patch('/folders/:folderId', asyncHandler(folderRename));
knowledgeRoutes.delete('/folders/:folderId', asyncHandler(folderRemove));
knowledgeRoutes.get('/documents', asyncHandler(documentList));
knowledgeRoutes.post('/documents/upload', uploadMiddleware, asyncHandler(documentUpload));
knowledgeRoutes.post('/search', asyncHandler(documentSearch));
knowledgeRoutes.get('/documents/:documentId', asyncHandler(documentGet));
knowledgeRoutes.get('/documents/:documentId/file', asyncHandler(documentFile));
knowledgeRoutes.get('/documents/:documentId/ocr', asyncHandler(documentOcr));
knowledgeRoutes.patch('/documents/:documentId', asyncHandler(documentPatch));
knowledgeRoutes.delete('/documents/:documentId', asyncHandler(documentRemove));
