import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Applies or discards a pending memory operation and refreshes the queue. */
export function useResolveMemoryOperation() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation(
    trpc.memory.resolveOperation.mutationOptions({
      onSuccess: () => {
        void queryClient.invalidateQueries(trpc.memory.operations.queryFilter());
        void queryClient.invalidateQueries(trpc.memory.list.queryFilter());
      },
    }),
  );
}
