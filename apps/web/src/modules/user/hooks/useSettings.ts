import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** Current user settings, from the tRPC `user.getSettings` procedure. */
export function useSettings(enabled = true) {
  const trpc = useTRPC();
  return useQuery({ ...trpc.user.getSettings.queryOptions(), enabled });
}
