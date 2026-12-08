import { z } from 'zod';
import type { DocumentItem, Folder, FolderContents } from '@mera/types';

/** `documents.fileType` value that marks a folder node in the tree. */
export const FOLDER_FILE_TYPE = 'custom/folder';

export const createFolderBody = z.object({
  name: z.string(),
  parentId: z.string().nullable().optional(),
});

export const renameBody = z.object({
  name: z.string(),
});

export const listQuery = z.object({
  parentId: z.string().optional(),
});

/** Query for the multipart upload route; `scope` is accepted for wire compatibility. */
export const uploadQuery = z.object({
  scope: z.string().optional(),
  parentId: z.string().optional(),
});

/** Body for `POST /knowledge/search` (semantic search over embedded chunks). */
export const searchBody = z.object({
  query: z.string().min(1),
  documentIds: z.array(z.string()).optional(),
  topK: z.number().int().positive().max(50).optional(),
  minScore: z.number().min(-1).max(1).optional(),
});

/** Document fields a PATCH may change; every other key is dropped. */
export const updateBody = z.object({
  title: z.string().optional(),
  filename: z.string().optional(),
  description: z.string().optional(),
});

export const UPDATE_ALLOWED_FIELDS = ['title', 'filename', 'description'] as const;

export interface DocumentUpdates {
  title?: string;
  filename?: string;
  description?: string;
}

export type FolderRecord = Folder;
export type DocumentRecord = DocumentItem;
export type ContentsRecord = FolderContents;
