import { createTRPCContext } from '@trpc/tanstack-react-query';
import { createClient } from '@mera/trpc/client';
import type { AppRouter } from '@mera/server/api/trpc/router';

// Transport only: the typed client and the React Query glue every feature
// module shares. Feature hooks live in `modules/<cap>`, not here.
export const trpcClient = createClient<AppRouter>('/trpc');

export const { TRPCProvider, useTRPC } = createTRPCContext<AppRouter>();
