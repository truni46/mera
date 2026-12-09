import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** The user's stored memories; the query runs only while `enabled`. */
export function useMemories(enabled = true) {
  const trpc = useTRPC();
  return useQuery({ ...trpc.memory.list.queryOptions(), enabled });
}
