import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Saved BYOK credentials for the current user (never the plain key). */
export function useProviderCredentials() {
  const trpc = useTRPC();
  return useQuery(trpc.aiProvider.list.queryOptions());
}

export function useSaveProviderCredential() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation(
    trpc.aiProvider.save.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.aiProvider.list.queryFilter()),
    }),
  );
}

export function useRemoveProviderCredential() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation(
    trpc.aiProvider.remove.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.aiProvider.list.queryFilter()),
    }),
  );
}
