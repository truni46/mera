import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Soft-deletes a memory and refreshes the cached list. */
export function useDeleteMemory() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation(
    trpc.memory.delete.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.memory.list.queryFilter()),
    }),
  );
}
