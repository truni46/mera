import { createTRPCClient, httpBatchLink, type TRPCLink } from '@trpc/client';
import type { AnyRouter } from '@trpc/server';
import superjson from 'superjson';

/**
 * Builds the typed client the SPA hands to React Query. The caller passes the
 * server's router type, so procedures stay type-safe end to end.
 *
 * The cast is only about the link's `transformer`: the router type is generic
 * here, so TS cannot see the transformer flag its `initTRPC` set. Both ends use
 * superjson (see `init.ts`).
 */
export function createClient<TRouter extends AnyRouter>(url: string) {
  return createTRPCClient<TRouter>({
    links: [httpBatchLink({ url, transformer: superjson }) as unknown as TRPCLink<TRouter>],
  });
}
