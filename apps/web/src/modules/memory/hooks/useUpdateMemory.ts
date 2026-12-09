import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Applies a user edit to a memory; the backend then locks the row. */
export function useUpdateMemory() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation(
    trpc.memory.update.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.memory.list.queryFilter()),
    }),
  );
}
