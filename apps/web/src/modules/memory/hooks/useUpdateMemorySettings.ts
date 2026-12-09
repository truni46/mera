import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Turns memory collection on or off and refreshes the cached settings. */
export function useUpdateMemorySettings() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation(
    trpc.memory.updateSettings.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.memory.settings.queryFilter()),
    }),
  );
}
