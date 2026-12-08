import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Current user, read through the tRPC `user.me` procedure. */
export function useCurrentUser() {
  const trpc = useTRPC();
  return useQuery(trpc.user.me.queryOptions());
}
