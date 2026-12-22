import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Agents visible to the signed-in user (own plus admin-shared); the composer's picker lists them. */
export function useAgents() {
  const trpc = useTRPC();
  return useQuery(trpc.agent.list.queryOptions());
}
