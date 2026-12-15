import { TRPCError, authedProcedure, router } from '@mera/trpc';
import { z } from 'zod';
import { SUPPORTED_PROVIDERS } from '../../../integrations/ai/model';
import {
  listProviderSummaries,
  removeProviderCredential,
  saveProviderCredential,
} from '../../../services/aiProvider';

const provider = z.enum(SUPPORTED_PROVIDERS);

const saveBody = z.object({
  provider,
  apiKey: z.string().min(1),
  baseUrl: z.string().url().optional(),
});

/** Per-user BYOK credentials. Keys are encrypted before they reach the database. */
export const aiProviderRouter = router({
  list: authedProcedure.query(({ ctx }) => listProviderSummaries(ctx.db, ctx.user.id)),

  save: authedProcedure
    .input(saveBody)
    .mutation(({ ctx, input }) => saveProviderCredential(ctx.db, ctx.user.id, input)),

  remove: authedProcedure.input(z.object({ provider })).mutation(async ({ ctx, input }) => {
    const removed = await removeProviderCredential(ctx.db, ctx.user.id, input.provider);
    if (!removed) {
      throw new TRPCError({ code: 'NOT_FOUND', message: 'Provider credential not found' });
    }
    return { success: true };
  }),
});
