import { z } from 'zod';
import type { Folder } from '@shared/types/folder';

export const createBody = z.object({
  name: z.string(),
  parentId: z.string().nullable().optional(),
});

export const renameBody = z.object({
  name: z.string(),
});

export type FolderRecord = Folder;
