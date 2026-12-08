import { authedProcedure, router } from '@mera/trpc';

/** Thin router for the current user: authorization only, no business logic. */
export const userRouter = router({
  me: authedProcedure.query(({ ctx }) => ctx.user),
});
