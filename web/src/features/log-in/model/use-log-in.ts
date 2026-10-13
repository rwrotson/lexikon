import { useMutation, useQueryClient } from '@tanstack/react-query';

import { sessionKeys, useSessionRepository } from '@/entities/session';

/** Logs in and stores the user as the current session. */
export function useLogIn() {
  const repository = useSessionRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ email, password }: { email: string; password: string }) =>
      repository.logIn(email, password),
    onSuccess: (user) => {
      queryClient.setQueryData(sessionKeys.current(), user);
    },
  });
}
