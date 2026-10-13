import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  type WordFilter,
  type WordRepository,
  WordRepositoryProvider,
  WORD_PAGE_SIZE,
} from '@/entities/word';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { createQueryWrapper } from '@/shared/testing';

import { WordList } from './word-list';

const words = [
  makeWord({ id: '1', text: 'Haus', translation: 'дом' }),
  makeWord({ id: '2', text: 'maison', language: 'fr', translation: 'дом' }),
  makeWord({ id: '3', text: 'Baum', translation: 'дерево', status: 'learning' }),
];

function Harness({
  initial,
  onChange,
}: {
  initial: WordFilter;
  onChange: (filter: WordFilter) => void;
}): ReactNode {
  const [filter, setFilter] = useState(initial);
  return (
    <>
      <WordList
        filter={filter}
        onFilterChange={(next) => {
          onChange(next);
          setFilter(next);
        }}
        renderTitle={(word) => <a href={`/words/${word.id}`}>{word.text}</a>}
      />
      <button
        type="button"
        onClick={() => {
          setFilter({});
        }}
      >
        Reset
      </button>
    </>
  );
}

function renderList(
  repository: WordRepository = createFakeWordRepository(words),
  initial: WordFilter = {},
) {
  const onChange = vi.fn();
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <Harness initial={initial} onChange={onChange} />
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
  return { onChange };
}

const titles = async () =>
  within(await screen.findByRole('list', { name: 'Word list' }))
    .getAllByRole('link')
    .map((link) => link.textContent);

describe('WordList', () => {
  it('shows a loading state, then the words with links', async () => {
    renderList();

    expect(screen.getByRole('status')).toHaveTextContent('Loading words');
    await expect(titles()).resolves.toEqual(['Haus', 'maison', 'Baum']);
    expect(screen.getByRole('link', { name: 'Haus' })).toHaveAttribute('href', '/words/1');
  });

  it('searches after a pause in typing', async () => {
    const { onChange } = renderList();

    await userEvent.type(await screen.findByRole('searchbox', { name: 'Search' }), 'дерев');

    await waitFor(() => {
      expect(onChange).toHaveBeenLastCalledWith({ q: 'дерев' });
    });
    await waitFor(async () => {
      await expect(titles()).resolves.toEqual(['Baum']);
    });
    expect(onChange).toHaveBeenCalledOnce();
  });

  it('filters by a complete language code and by status', async () => {
    const { onChange } = renderList();
    const language = await screen.findByRole('textbox', { name: 'Language' });

    await userEvent.type(language, 'f');
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.type(language, 'r');
    await waitFor(async () => {
      await expect(titles()).resolves.toEqual(['maison']);
    });
    await userEvent.clear(language);
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'Learning');

    await waitFor(async () => {
      await expect(titles()).resolves.toEqual(['Baum']);
    });
    expect(onChange).toHaveBeenLastCalledWith({ language: undefined, status: 'learning' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'Any');
    expect(onChange).toHaveBeenLastCalledWith({ language: undefined, status: undefined });
  });

  it('follows filter changes from outside', async () => {
    renderList(createFakeWordRepository(words), { q: 'Haus', language: 'de' });

    expect(await screen.findByRole('searchbox', { name: 'Search' })).toHaveValue('Haus');
    await userEvent.click(screen.getByRole('button', { name: 'Reset' }));

    expect(screen.getByRole('searchbox', { name: 'Search' })).toHaveValue('');
    expect(screen.getByRole('textbox', { name: 'Language' })).toHaveValue('');
  });

  it('distinguishes an empty dictionary from no matches', async () => {
    renderList(createFakeWordRepository());
    expect(await screen.findByText(/No words yet/)).toBeVisible();
  });

  it('reports when filters match nothing', async () => {
    renderList(createFakeWordRepository(words), { status: 'mature' });
    expect(await screen.findByText('No words match these filters.')).toBeVisible();
  });

  it('loads more pages', async () => {
    const many = Array.from({ length: WORD_PAGE_SIZE + 1 }, (_, index) =>
      makeWord({ id: String(index), text: `word${String(index)}` }),
    );
    renderList(createFakeWordRepository(many));

    expect(await titles()).toHaveLength(WORD_PAGE_SIZE);
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(async () => {
      expect(await titles()).toHaveLength(WORD_PAGE_SIZE + 1);
    });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('reports a failed next page', async () => {
    const many = Array.from({ length: WORD_PAGE_SIZE + 1 }, (_, index) =>
      makeWord({ id: String(index), text: `word${String(index)}` }),
    );
    const repository = createFakeWordRepository(many);
    renderList(repository);
    await titles();
    vi.spyOn(repository, 'list').mockRejectedValue(new Error('offline'));

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Something unexpected happened');
  });

  it('shows an error and retries', async () => {
    const repository = createFakeWordRepository(words);
    vi.spyOn(repository, 'list').mockRejectedValueOnce(new Error('offline'));
    renderList(repository);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load words');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await expect(titles()).resolves.toHaveLength(3);
  });
});
