import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useWordRepository, wordKeys } from '@/entities/word';

/** Deletes several words and their reviews, all or none. */
export function useDeleteWords() {
  const repository = useWordRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (ids: readonly string[]) => repository.removeMany(ids),
    onSuccess: (_result, ids) => {
      for (const id of ids) {
        queryClient.removeQueries({ queryKey: wordKeys.detail(id) });
        queryClient.removeQueries({ queryKey: wordKeys.history(id) });
      }
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: wordKeys.all }),
  });
}
