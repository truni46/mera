import { TRPCError } from '@trpc/server';
import { publicProcedure } from '../init';

/** Rejects the call unless the context carries a resolved user, then narrows it. */
export const authedProcedure = publicProcedure.use(({ ctx, next }) => {
  if (ctx.user === null) {
    throw new TRPCError({ code: 'UNAUTHORIZED', message: 'Authentication required' });
  }

  return next({ ctx: { ...ctx, user: ctx.user } });
});
