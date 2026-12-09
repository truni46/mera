import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** The pending memory review queue. */
export function useMemoryOperations(enabled = true) {
  const trpc = useTRPC();
  return useQuery({ ...trpc.memory.operations.queryOptions(), enabled });
}
