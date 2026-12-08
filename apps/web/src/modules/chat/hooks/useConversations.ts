import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Conversations of the current user, newest activity first. */
export function useConversations(enabled = true) {
  const trpc = useTRPC();
  return useQuery({ ...trpc.chat.listConversations.queryOptions(), enabled });
}
