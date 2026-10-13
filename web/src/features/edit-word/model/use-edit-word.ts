import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useWordRepository, type WordChanges, wordKeys } from '@/entities/word';

/** Saves changes to a word and refreshes word queries. */
export function useEditWord(id: string) {
  const repository = useWordRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (changes: WordChanges) => repository.update(id, changes),
    onSuccess: (word) => {
      queryClient.setQueryData(wordKeys.detail(id), word);
      return queryClient.invalidateQueries({ queryKey: wordKeys.all });
    },
  });
}
