import { useQuery } from '@tanstack/react-query';
import { useTRPC } from '@/lib/trpc';

/** The user's memory settings (whether memory is on). */
export function useMemorySettings(enabled = true) {
  const trpc = useTRPC();
  return useQuery({ ...trpc.memory.settings.queryOptions(), enabled });
}
