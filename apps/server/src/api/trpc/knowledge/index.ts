import { z } from 'zod';
import { TRPCError, authedProcedure, router } from '@mera/trpc';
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
} from '../../../services/knowledge';
import { retrieveKnowledge } from '../../../services/knowledge/retrieval';

/** Thin router for the knowledge capability: authorization + validation only. */
export const knowledgeRouter = router({
  folderCreate: authedProcedure
    .input(z.object({ name: z.string(), parentId: z.string().nullable().optional() }))
    .mutation(({ ctx, input }) =>
      createFolder(ctx.db, ctx.user.id, input.name, input.parentId ?? null),
    ),

  folderContents: authedProcedure
    .input(z.object({ parentId: z.string().nullable().optional() }))
    .query(async ({ ctx, input }) => {
      const parentId = input.parentId ?? null;
      if (parentId !== null) {
        const folder = await getFolder(ctx.db, parentId, ctx.user.id);
        if (folder === null) throw new TRPCError({ code: 'NOT_FOUND', message: 'Folder not found' });
      }
      return getContents(ctx.db, ctx.user.id, parentId);
    }),

  folderRename: authedProcedure
    .input(z.object({ folderId: z.string(), name: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const renamed = await renameFolder(ctx.db, input.folderId, ctx.user.id, input.name);
      if (renamed === null) throw new TRPCError({ code: 'NOT_FOUND', message: 'Folder not found' });
      return renamed;
    }),

  folderDelete: authedProcedure
    .input(z.object({ folderId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const deleted = await deleteFolder(ctx.db, input.folderId, ctx.user.id);
      if (!deleted) throw new TRPCError({ code: 'NOT_FOUND', message: 'Folder not found' });
      return { success: true };
    }),

  documentList: authedProcedure
    .input(z.object({ parentId: z.string().optional() }))
    .query(async ({ ctx, input }) => {
      const parentId = input.parentId;
      if (parentId !== undefined) {
        const folder = await getFolder(ctx.db, parentId, ctx.user.id);
        if (folder === null) throw new TRPCError({ code: 'NOT_FOUND', message: 'Folder not found' });
        return (await getContents(ctx.db, ctx.user.id, parentId)).documents;
      }
      return listDocuments(ctx.db, ctx.user.id);
    }),

  documentGet: authedProcedure
    .input(z.object({ documentId: z.string() }))
    .query(async ({ ctx, input }) => {
      const document = await getDocument(ctx.db, input.documentId, ctx.user.id);
      if (document === null) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Document not found' });
      }
      return document;
    }),

  documentUpdate: authedProcedure
    .input(
      z.object({
        documentId: z.string(),
        title: z.string().optional(),
        filename: z.string().optional(),
        description: z.string().optional(),
      }),
    )
    .mutation(async ({ ctx, input }) => {
      const updated = await updateDocument(ctx.db, input.documentId, ctx.user.id, {
        title: input.title,
        filename: input.filename,
        description: input.description,
      });
      if (updated === null) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Document not found' });
      }
      return updated;
    }),

  documentDelete: authedProcedure
    .input(z.object({ documentId: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const deleted = await deleteDocument(ctx.db, input.documentId, ctx.user.id);
      if (!deleted) throw new TRPCError({ code: 'NOT_FOUND', message: 'Document not found' });
      return { success: true };
    }),

  search: authedProcedure
    .input(
      z.object({
        query: z.string().min(1),
        documentIds: z.array(z.string()).optional(),
        topK: z.number().int().positive().max(50).optional(),
        minScore: z.number().min(-1).max(1).optional(),
      }),
    )
    .query(({ ctx, input }) =>
      retrieveKnowledge(ctx.db, ctx.user.id, input.query, {
        documentIds: input.documentIds,
        topK: input.topK,
        minScore: input.minScore,
      }),
    ),
});
