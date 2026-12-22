import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';

import { type Exercise, type Grade, useWordRepository, type Word, wordKeys } from '@/entities/word';

/** Marks word data stale without refetching, so a running session keeps its words. */
function storeRescheduled(queryClient: QueryClient, word: Word): Promise<void> {
  queryClient.setQueryData(wordKeys.detail(word.id), word);
  return queryClient.invalidateQueries({ queryKey: wordKeys.all, refetchType: 'none' });
}

/** Records an answer. */
export function useGradeWord() {
  const repository = useWordRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, grade, exercise }: { id: string; grade: Grade; exercise: Exercise }) =>
      repository.review(id, grade, exercise),
    onSuccess: ({ word }) => storeRescheduled(queryClient, word),
  });
}

/** Deletes a word's latest answer and restores its previous schedule. */
export function useUndoGrade() {
  const repository = useWordRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, reviewId }: { id: string; reviewId: string }) =>
      repository.undoReview(id, reviewId),
    onSuccess: (word) => storeRescheduled(queryClient, word),
  });
}
