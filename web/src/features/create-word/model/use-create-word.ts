import { useMutation, useQueryClient } from '@tanstack/react-query';

import { type NewWord, useWordRepository, wordKeys } from '@/entities/word';

/** Saves a word and refreshes word queries. */
export function useCreateWord() {
  const repository = useWordRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (word: NewWord) => repository.create(word),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: wordKeys.all }),
  });
}
