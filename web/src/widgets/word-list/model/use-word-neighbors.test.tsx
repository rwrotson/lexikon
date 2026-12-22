import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { WORD_PAGE_SIZE, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { createQueryWrapper } from '@/shared/testing';

import { useWordNeighbors } from './use-word-neighbors';

const words = Array.from({ length: WORD_PAGE_SIZE + 1 }, (_, index) =>
  makeWord({ id: String(index) }),
);

function renderNeighbors(wordId: string | undefined) {
  const repository = createFakeWordRepository(words);
  const list = vi.spyOn(repository, 'list');
  const QueryWrapper = createQueryWrapper();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>{children}</WordRepositoryProvider>
    </QueryWrapper>
  );
  const { result } = renderHook(() => useWordNeighbors({}, wordId), { wrapper });
  return { result, list };
}

describe('useWordNeighbors', () => {
  it('gives the words around one and loads the next page at the end', async () => {
    const { result } = renderNeighbors(String(WORD_PAGE_SIZE - 1));
    await waitFor(() => {
      expect(result.current.previousId).toBe(String(WORD_PAGE_SIZE - 2));
    });
    expect(result.current.nextId).toBeUndefined();

    await act(async () => {
      await expect(result.current.loadNextId()).resolves.toBe(String(WORD_PAGE_SIZE));
    });
    await waitFor(() => {
      expect(result.current.nextId).toBe(String(WORD_PAGE_SIZE));
    });
  });

  it('gives nothing for a word outside the loaded pages', async () => {
    const { result, list } = renderNeighbors('elsewhere');
    await waitFor(() => {
      expect(list).toHaveBeenCalled();
    });

    await expect(result.current.loadNextId()).resolves.toBeUndefined();
    expect(result.current.previousId).toBeUndefined();
    expect(list).toHaveBeenCalledOnce();
  });
});
