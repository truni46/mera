import { z } from 'zod';
import type { DocumentItem } from '@shared/types/document';

export const listQuery = z.object({
  scope: z.string().optional(),
  parentId: z.string().optional(),
});

/** Mirrors the ALLOWED set in the Python repository; everything else is ignored. */
export const updateBody = z.object({
  filename: z.string().optional(),
  scope: z.string().optional(),
  ownerId: z.string().optional(),
  ownerType: z.string().optional(),
});

export const UPDATE_ALLOWED_FIELDS = ['filename', 'scope', 'ownerId', 'ownerType'] as const;

export interface DocumentUpdates {
  filename?: string;
  scope?: string;
  ownerId?: string;
  ownerType?: string;
}

export type Document = DocumentItem;
