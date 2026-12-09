import { z } from 'zod';
import { TRPCError, authedProcedure, router } from '@mera/trpc';
import { createKey, listKeys, revokeKey } from '../../../services/apiKey';

/** Thin router for API keys: authorization + validation only. */
export const apiKeyRouter = router({
  list: authedProcedure.query(({ ctx }) => listKeys(ctx.db, ctx.user.id)),

  create: authedProcedure
    .input(z.object({ name: z.string().min(1) }))
    .mutation(({ ctx, input }) => createKey(ctx.db, ctx.user.id, input.name)),

  revoke: authedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(async ({ ctx, input }) => {
      const revoked = await revokeKey(ctx.db, ctx.user.id, input.id);
      if (!revoked) throw new TRPCError({ code: 'NOT_FOUND', message: 'API key not found' });
      return { success: true };
    }),
});
