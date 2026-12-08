import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Renames a conversation and refreshes the list. */
export function useUpdateConversation() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation(
    trpc.chat.updateConversation.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.chat.listConversations.queryFilter()),
    }),
  );
}
