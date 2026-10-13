import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useWordRepository, wordKeys, WordNotFoundError } from '@/entities/word';

/** Deletes a word and its reviews; a word that is already gone counts as deleted. */
export function useDeleteWord() {
  const repository = useWordRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      try {
        await repository.remove(id);
      } catch (error) {
        if (!(error instanceof WordNotFoundError)) {
          throw error;
        }
      }
    },
    onSuccess: (_result, id) => {
      // The detail page is still mounted until the caller navigates away; do not refetch it.
      queryClient.removeQueries({ queryKey: wordKeys.detail(id) });
      queryClient.removeQueries({ queryKey: wordKeys.history(id) });
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: wordKeys.all }),
  });
}
