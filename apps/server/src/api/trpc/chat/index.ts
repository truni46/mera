import { z } from 'zod';
import { TRPCError, authedProcedure, router } from '@mera/trpc';
import {
  createConversation,
  deleteConversation,
  getConversation,
  getHistory,
  listConversations,
  updateConversation,
} from '../../../services/chat';
import { resolveApproval } from '../../../services/chat/approval';

const conversationId = z.object({ conversationId: z.string().min(1) });

/** Thin router for the chat capability: authorization + validation only. */
export const chatRouter = router({
  listConversations: authedProcedure.query(({ ctx }) =>
    listConversations(ctx.db, ctx.user.id),
  ),

  getConversation: authedProcedure.input(conversationId).query(async ({ ctx, input }) => {
    const conversation = await getConversation(ctx.db, input.conversationId, ctx.user.id);
    if (conversation === null) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Conversation not found' });
    }
    return conversation;
  }),

  createConversation: authedProcedure
    .input(z.object({ title: z.string().optional() }))
    .mutation(({ ctx, input }) => createConversation(ctx.db, ctx.user.id, input.title)),

  updateConversation: authedProcedure
    .input(z.object({ conversationId: z.string().min(1), title: z.string().optional() }))
    .mutation(async ({ ctx, input }) => {
      const conversation = await updateConversation(
        ctx.db,
        input.conversationId,
        ctx.user.id,
        input.title,
      );
      if (conversation === null) {
        throw new TRPCError({ code: 'NOT_FOUND', message: 'Conversation not found' });
      }
      return conversation;
    }),

  deleteConversation: authedProcedure.input(conversationId).mutation(async ({ ctx, input }) => {
    const deleted = await deleteConversation(ctx.db, input.conversationId, ctx.user.id);
    if (!deleted) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Conversation not found' });
    }
    return { success: true };
  }),

  history: authedProcedure.input(conversationId).query(async ({ ctx, input }) => {
    const messages = await getHistory(ctx.db, input.conversationId, ctx.user.id);
    if (messages === null) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Conversation not found' });
    }
    return messages;
  }),

  resolveApproval: authedProcedure
    .input(
      z.object({
        runId: z.string().min(1),
        approved: z.boolean(),
        reason: z.string().optional(),
      }),
    )
    .mutation(({ ctx, input }) => resolveApproval(ctx.db, ctx.user.id, input)),
});
