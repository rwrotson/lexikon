import { useMutation, useQueryClient } from '@tanstack/react-query';

import { useWordRepository, wordKeys } from '@/entities/word';

/** Adds tags to several words, all or none. */
export function useTagWords() {
  const repository = useWordRepository();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ ids, tags }: { ids: readonly string[]; tags: readonly string[] }) =>
      repository.addTags(ids, tags),
    onSettled: () => queryClient.invalidateQueries({ queryKey: wordKeys.all }),
  });
}
