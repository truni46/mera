import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Creates a conversation and refreshes the list. */
export function useCreateConversation() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation(
    trpc.chat.createConversation.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.chat.listConversations.queryFilter()),
    }),
  );
}
