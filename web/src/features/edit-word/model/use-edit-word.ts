import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useWordRepository, type Word, type WordChanges, wordKeys } from '@/entities/word';

function useSaveWord<Changes>(id: string, save: (changes: Changes) => Promise<Word>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: save,
    onSuccess: (word) => {
      queryClient.setQueryData(wordKeys.detail(id), word);
      return queryClient.invalidateQueries({ queryKey: wordKeys.all });
    },
  });
}

/** Saves changes to a word and refreshes word queries. */
export function useEditWord(id: string) {
  const repository = useWordRepository();
  return useSaveWord(id, (changes: WordChanges) => repository.update(id, changes));
}

/** Refreshes the current word's dictionary entry. */
export function useRefreshDictionary(id: string) {
  const repository = useWordRepository();
  return useSaveWord(id, () => repository.refreshDictionary(id));
}
