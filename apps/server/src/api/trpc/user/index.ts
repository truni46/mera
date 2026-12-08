import { z } from 'zod';
import { authedProcedure, router } from '@mera/trpc';
import { getSettings, updateSettings } from '../../../services/user';

const settingsBody = z.record(z.string(), z.unknown());

/** Thin router for the current user: authorization + validation only. */
export const userRouter = router({
  me: authedProcedure.query(({ ctx }) => ctx.user),
  getSettings: authedProcedure.query(({ ctx }) => getSettings(ctx.db, ctx.user.id)),
  updateSettings: authedProcedure
    .input(settingsBody)
    .mutation(({ ctx, input }) => updateSettings(ctx.db, ctx.user.id, input)),
});
