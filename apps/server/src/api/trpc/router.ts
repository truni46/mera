import { router } from '@mera/trpc';
import { userRouter } from './user';

/** Root router; capability routers merge here as they are ported (Phase 5). */
export const appRouter = router({
  user: userRouter,
});

export type AppRouter = typeof appRouter;
