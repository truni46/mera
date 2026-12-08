import { Router } from 'express';
import { asyncHandler } from '../../common/errors';
import { requireAuth } from '../../common/deps';
import {
  documentGet,
  documentList,
  documentPatch,
  documentRemove,
  folderContents,
  folderCreate,
  folderRemove,
  folderRename,
} from './controller';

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
knowledgeRoutes.get('/documents/:documentId', asyncHandler(documentGet));
knowledgeRoutes.patch('/documents/:documentId', asyncHandler(documentPatch));
knowledgeRoutes.delete('/documents/:documentId', asyncHandler(documentRemove));
