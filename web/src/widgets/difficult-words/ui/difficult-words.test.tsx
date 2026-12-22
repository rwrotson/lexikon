import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { createQueryWrapper } from '@/shared/testing';

import { DifficultWords } from './difficult-words';

function renderWords(repository: WordRepository): void {
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <DifficultWords
          renderWordLink={(word) => <a href={`/words/${word.id}`}>{word.text}</a>}
          renderTrainLink={(label) => <a href="/review?difficult">{label}</a>}
        />
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
}

describe('DifficultWords', () => {
  it('lists the five hardest words and offers to train them', async () => {
    const repository = createFakeWordRepository(
      Array.from({ length: 6 }, (_, index) =>
        makeWord({ id: String(index), text: `Wort${String(index)}` }),
      ),
    );
    for (let index = 0; index < 6; index += 1) {
      await repository.review(String(index), 'again', 'flashcard');
      await repository.review(String(index), 'again', 'flashcard');
    }
    const list = vi.spyOn(repository, 'list');
    renderWords(repository);

    expect(await screen.findByRole('link', { name: 'Wort0' })).toHaveAttribute('href', '/words/0');
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.getByRole('link', { name: 'Train difficult words' })).toBeVisible();
    expect(list).toHaveBeenCalledWith({ difficult: true, sort: 'difficulty' }, undefined);
  });

  it('is absent when no word is difficult', async () => {
    const repository = createFakeWordRepository([makeWord({ id: '1' })]);
    const list = vi.spyOn(repository, 'list');
    renderWords(repository);

    await waitFor(() => {
      expect(list).toHaveBeenCalled();
    });
    await expect(list.mock.results[0]?.value).resolves.toMatchObject({ words: [] });
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
  });

  it('shows an error and retries', async () => {
    const repository = createFakeWordRepository();
    vi.spyOn(repository, 'list').mockRejectedValueOnce(new Error('offline'));
    renderWords(repository);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load difficult words');
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    });
  });
});
