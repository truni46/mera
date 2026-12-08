import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Persists a settings patch and refreshes the cached settings. */
export function useUpdateSettings() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation(
    trpc.user.updateSettings.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.user.getSettings.queryFilter()),
    }),
  );
}
