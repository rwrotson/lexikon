import { useMutation, useQueryClient } from '@tanstack/react-query';

import { type Grade, useWordRepository, wordKeys } from '@/entities/word';

/** Records a flashcard answer. */
export function useGradeWord() {
  const repository = useWordRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, grade }: { id: string; grade: Grade }) =>
      repository.review(id, grade, 'flashcard'),
    onSuccess: ({ word }) => {
      queryClient.setQueryData(wordKeys.detail(word.id), word);
      // Mark word data stale without refetching: the running session keeps its queue.
      return queryClient.invalidateQueries({ queryKey: wordKeys.all, refetchType: 'none' });
    },
  });
}
