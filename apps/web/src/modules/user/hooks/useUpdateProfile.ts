import { useMutation, useQueryClient } from '@tanstack/react-query';
import { authClient } from '@/lib/authClient';
import { useTRPC } from '@/lib/trpc';

/** Renames the signed-in user. Better Auth owns the write, so the session refreshes too. */
export function useUpdateProfile() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (fullName: string) => {
      const { error } = await authClient.updateUser({ name: fullName });
      if (error) {
        throw new Error(error.message ?? 'Could not update your name');
      }
      return fullName;
    },
    onSuccess: () => queryClient.invalidateQueries(trpc.user.me.queryFilter()),
  });
}
