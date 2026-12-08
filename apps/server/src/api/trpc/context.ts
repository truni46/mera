import type { Context } from '@mera/trpc';
import { auth } from '../../auth';
import { db } from '../../db/client';

/** Resolves the Better Auth session into `ctx.user`; null when unauthenticated. */
export async function createContext({ req }: { req: Request }): Promise<Context> {
  const session = await auth.api.getSession({ headers: req.headers });

  return {
    db,
    user:
      session === null
        ? null
        : {
            id: session.user.id,
            email: session.user.email,
            username: (session.user.username as string | null | undefined) ?? null,
            fullName: session.user.name ?? null,
            role: (session.user.role as string | null | undefined) ?? null,
          },
  };
}
