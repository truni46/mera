import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Agents the signed-in user authored; the composer's picker lists them. */
export function useAgents() {
  const trpc = useTRPC();
  return useQuery(trpc.agent.list.queryOptions());
}
