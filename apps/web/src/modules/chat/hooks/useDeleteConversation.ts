import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Deletes a conversation and refreshes the list. */
export function useDeleteConversation() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation(
    trpc.chat.deleteConversation.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.chat.listConversations.queryFilter()),
    }),
  );
}
