import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  type WordFilter,
  type WordRepository,
  WordRepositoryProvider,
  WORD_PAGE_SIZE,
} from '@/entities/word';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { createQueryWrapper } from '@/shared/testing';
import { ToastProvider } from '@/shared/ui';

import { WordList, type WordListProps } from './word-list';
import { useSelfCheckStore } from '../model/self-check-store';

const words = [
  makeWord({ id: '1', text: 'Haus', translation: 'дом', tags: ['home'] }),
  makeWord({ id: '2', text: 'maison', language: 'fr', translation: 'дом', tags: ['home', 'fr'] }),
  makeWord({ id: '3', text: 'Baum', translation: 'дерево', status: 'learning', tags: ['nature'] }),
];

const many = (count: number) =>
  Array.from({ length: count }, (_, index) =>
    makeWord({ id: String(index), text: `word${String(index)}` }),
  );

/** Stands in for the browser's observer; `scrollToEnd()` reports the sentinel as visible. */
class FakeObserver {
  static readonly live = new Set<IntersectionObserverCallback>();
  private readonly callback: IntersectionObserverCallback;

  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
  }

  observe(): void {
    FakeObserver.live.add(this.callback);
  }

  disconnect(): void {
    FakeObserver.live.delete(this.callback);
  }
}

const scrollToEnd = (): void => {
  act(() => {
    for (const callback of FakeObserver.live) {
      callback([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
    }
  });
};

beforeEach(() => {
  FakeObserver.live.clear();
  vi.stubGlobal('IntersectionObserver', FakeObserver);
});

afterEach(() => {
  useSelfCheckStore.setState({ hidden: false });
  localStorage.clear();
});

type Extra = Partial<Omit<WordListProps, 'filter' | 'onFilterChange'>>;

function Harness({
  initial,
  onChange,
  extra,
}: {
  initial: WordFilter;
  onChange: (filter: WordFilter) => void;
  extra: Extra;
}): ReactNode {
  const [filter, setFilter] = useState(initial);
  const [activeId, setActiveId] = useState(extra.activeId);
  return (
    <>
      <WordList
        filter={filter}
        onFilterChange={(next) => {
          onChange(next);
          setFilter(next);
        }}
        renderTitle={(word) => <a href={`/words/${word.id}`}>{word.text}</a>}
        {...extra}
        activeId={activeId}
        onOpen={(id) => {
          extra.onOpen?.(id);
          setActiveId(id);
        }}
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
  extra: Extra = {},
) {
  const onChange = vi.fn();
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <ToastProvider>
          <Harness initial={initial} onChange={onChange} extra={extra} />
        </ToastProvider>
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
  return { onChange };
}

const box = (name: string) => screen.getByRole('checkbox', { name });
const link = (name: string) => screen.getByRole('link', { name });
const announced = () => screen.getByRole('status', { name: 'Selection' });

const openFilters = async () =>
  userEvent.click(await screen.findByRole('button', { name: /^Filters/ }));

const titles = async () =>
  within(await screen.findByRole('list', { name: 'Word list' }))
    .getAllByRole('link')
    .map((link) => link.textContent);

describe('WordList', () => {
  it('shows a loading state, then the words with links', async () => {
    renderList();

    expect(screen.getByText('Loading words')).toBeInTheDocument();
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

  it('distinguishes an empty dictionary from no matches', async () => {
    renderList(createFakeWordRepository());
    expect(await screen.findByText(/No words yet/)).toBeVisible();
  });

  it('reports when filters match nothing', async () => {
    renderList(createFakeWordRepository(words), { status: 'mature' });
    expect(await screen.findByText('No words match these filters.')).toBeVisible();
  });

  it('shows an error and retries', async () => {
    const repository = createFakeWordRepository(words);
    vi.spyOn(repository, 'list').mockRejectedValueOnce(new Error('offline'));
    renderList(repository);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load words');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await expect(titles()).resolves.toHaveLength(3);
  });

  it('filters by language, stage, tag, and difficulty, and clears them', async () => {
    const { onChange } = renderList();
    const chip = (name: RegExp) => screen.findByRole('button', { name });

    await userEvent.click(await chip(/^French 1/));
    await waitFor(async () => {
      await expect(titles()).resolves.toEqual(['maison']);
    });
    await userEvent.click(await chip(/^French 1/));
    await openFilters();
    await userEvent.click(await chip(/^Learning/));
    await waitFor(async () => {
      await expect(titles()).resolves.toEqual(['Baum']);
    });
    await userEvent.click(await chip(/^Any/));
    await userEvent.click(await chip(/^#home 2/));
    await waitFor(async () => {
      await expect(titles()).resolves.toEqual(['Haus', 'maison']);
    });
    await userEvent.click(await chip(/^Difficult 0/));
    expect(await screen.findByText('No words match these filters.')).toBeVisible();
    await userEvent.click(await chip(/^Difficult/));
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'text');
    expect(onChange).toHaveBeenLastCalledWith({ tag: 'home', sort: 'text' });
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(onChange).toHaveBeenLastCalledWith({ sort: 'text' });
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Sort' }), 'created');
    expect(onChange).toHaveBeenLastCalledWith({ sort: undefined });
  });

  it('shows the most used tags and offers the rest in a list', async () => {
    const tags = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const { onChange } = renderList(createFakeWordRepository([makeWord({ id: '1', tags })]));
    await openFilters();
    const more = await screen.findByRole('combobox', { name: 'More tags' });
    const group = screen.getByRole('group', { name: 'Tags' });

    expect(within(group).getAllByRole('button')).toHaveLength(5);
    await userEvent.selectOptions(more, 'g');

    expect(onChange).toHaveBeenLastCalledWith({ tag: 'g' });
    expect(within(group).getByRole('button', { name: /^#g/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('keeps unknown filters removable when the overview fails', async () => {
    const repository = createFakeWordRepository(words);
    vi.spyOn(repository, 'overview').mockRejectedValue(new Error('offline'));
    const { onChange } = renderList(repository, { language: 'it', tag: 'gone' });

    expect(await screen.findByText('No words match these filters.')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Italian' }));
    await userEvent.click(screen.getByRole('button', { name: 'Remove filter: #gone' }));

    expect(onChange).toHaveBeenLastCalledWith({ language: undefined, tag: undefined });
    await expect(titles()).resolves.toHaveLength(3);
    expect(screen.queryByRole('group', { name: 'Language' })).not.toBeInTheDocument();
  });

  it('offers all words when nothing matches', async () => {
    renderList(createFakeWordRepository(words), { q: 'zzz' });

    await userEvent.click(await screen.findByRole('button', { name: 'Show all words' }));

    await expect(titles()).resolves.toHaveLength(3);
  });

  it('selects rows, ranges, and everything loaded, and clears with Escape', async () => {
    renderList(undefined, {}, { renderTrain: (ids) => <a href="/review">Train {ids.length}</a> });
    await titles();
    const user = userEvent.setup();

    await user.click(box('Select Haus'));
    expect(announced()).toHaveTextContent('1 word selected');
    expect(box('Select all loaded')).toBePartiallyChecked();
    await user.keyboard('{Shift>}');
    await user.click(box('Select Baum'));
    await user.keyboard('{/Shift}');
    expect(announced()).toHaveTextContent('3 words selected');
    expect(box('Select all loaded')).toBeChecked();
    expect(link('Train 3')).toBeVisible();
    await user.keyboard('{Escape}');
    expect(announced()).toBeEmptyDOMElement();

    await user.click(box('Select all loaded'));
    await user.click(screen.getByRole('button', { name: 'Clear' }));
    expect(box('Select Haus')).not.toBeChecked();
    await user.click(box('Select Haus'));
    await user.click(box('Select Haus'));
    expect(screen.queryByRole('region', { name: 'Selection actions' })).not.toBeInTheDocument();
  });

  it('clears the selection when the filter changes', async () => {
    renderList();
    await titles();
    await userEvent.click(box('Select Haus'));

    await openFilters();
    await userEvent.click(screen.getByRole('button', { name: /^New/ }));

    expect(announced()).toBeEmptyDOMElement();
  });

  it('limits what a large selection can do', async () => {
    renderList(createFakeWordRepository(many(101)));
    await titles();
    for (let page = 0; page < 5; page += 1) {
      const loaded = (await titles()).length;
      scrollToEnd();
      await waitFor(async () => {
        expect((await titles()).length).toBeGreaterThan(loaded);
      });
    }
    await userEvent.click(box('Select all loaded'));

    for (const name of ['Tag', 'Train', 'Delete']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    expect(screen.getByRole('button', { name: 'Delete' })).toHaveAccessibleDescription(
      'Train takes up to 50 words. Tag and delete take up to 100.',
    );
  });

  it('deletes the selected words after confirmation', async () => {
    const repository = createFakeWordRepository(words);
    const onDeleted = vi.fn();
    renderList(repository, {}, { onDeleted });
    await titles();
    await userEvent.click(box('Select Haus'));
    await userEvent.click(box('Select Baum'));

    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete 2 words?' });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    await waitFor(async () => {
      await expect(titles()).resolves.toEqual(['maison']);
    });
    expect(onDeleted).toHaveBeenCalledExactlyOnceWith(['1', '3']);
    expect(announced()).toBeEmptyDOMElement();
  });

  it('adds comma-separated tags, and keeps the selection when a bulk change fails', async () => {
    const repository = createFakeWordRepository(words);
    const addTags = vi.spyOn(repository, 'addTags').mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(repository, 'removeMany').mockRejectedValue(new Error('offline'));
    renderList(repository);
    await titles();
    await userEvent.click(box('Select Haus'));

    await userEvent.click(screen.getByRole('button', { name: 'Tag' }));
    const input = screen.getByRole('combobox', { name: 'Tags' });
    await userEvent.click(screen.getByRole('button', { name: 'Add tags' }));
    expect(await screen.findByText('Enter a tag')).toBeVisible();
    await userEvent.type(input, 'trip, nat');
    await userEvent.click(await screen.findByRole('option', { name: 'trip, nature' }));
    await userEvent.click(screen.getByRole('button', { name: 'Add tags' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not add the tags');
    expect(announced()).toHaveTextContent('1 word selected');
    await userEvent.click(screen.getByRole('button', { name: 'Add tags' }));

    await waitFor(() => {
      expect(screen.queryByRole('form', { name: 'Add tags' })).not.toBeInTheDocument();
    });
    expect(addTags).toHaveBeenLastCalledWith(['1'], ['trip', 'nature']);
    await userEvent.click(screen.getByRole('button', { name: 'Tag' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('form', { name: 'Add tags' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
    const dialog = await screen.findByRole('alertdialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    expect(await screen.findAllByText('Could not delete the words')).not.toHaveLength(0);
    expect(announced()).toHaveTextContent('1 word selected');
  });

  it('hides translations until a row is hovered, focused, or revealed', async () => {
    renderList();
    await titles();
    const user = userEvent.setup();
    const row = () => screen.getByRole('article', { name: 'Haus' });

    await openFilters();
    await user.click(screen.getByRole('switch', { name: /Self-check/ }));
    expect(screen.queryByText('дом')).not.toBeInTheDocument();
    expect(localStorage.getItem('lexikon-self-check')).toContain('true');

    await user.hover(row());
    expect(row()).toHaveTextContent('дом');
    await user.unhover(row());
    expect(row()).not.toHaveTextContent('дом');

    // happy-dom does not tell keyboard focus from other focus.
    const anchor = link('Haus');
    const original = anchor.matches.bind(anchor);
    const matches = vi
      .spyOn(anchor, 'matches')
      .mockImplementation((selector) => selector === ':focus-visible' || original(selector));
    act(() => {
      link('Haus').focus();
    });
    expect(row()).toHaveTextContent('дом');
    act(() => {
      link('Haus').blur();
    });
    expect(row()).not.toHaveTextContent('дом');
    matches.mockRestore();

    await user.pointer({
      keys: '[TouchA]',
      target: screen.getByRole('button', { name: 'Show translation of Haus' }),
    });
    expect(row()).toHaveTextContent('дом');
    await user.click(screen.getByRole('button', { name: 'Hide translation of Haus' }));
    await user.unhover(row());
    expect(row()).not.toHaveTextContent('дом');

    await user.click(screen.getByRole('switch', { name: /Self-check/ }));
    expect(row()).toHaveTextContent('дом');
  });

  it('steps through words with J, K, and the arrows on a row', async () => {
    const onOpen = vi.fn();
    renderList(undefined, {}, { onOpen });
    await titles();

    await userEvent.keyboard('{ArrowDown}');
    expect(onOpen).not.toHaveBeenCalled();
    await userEvent.keyboard('j');
    expect(onOpen).toHaveBeenLastCalledWith('1');
    expect(link('Haus')).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    expect(onOpen).toHaveBeenLastCalledWith('2');
    expect(link('maison')).toHaveFocus();
    await userEvent.keyboard('k');
    expect(onOpen).toHaveBeenLastCalledWith('1');
    onOpen.mockClear();
    await userEvent.keyboard('k{Shift>}J{/Shift}{Control>}j{/Control}');
    await userEvent.type(screen.getByRole('searchbox'), 'j');
    screen.getByRole('combobox', { name: 'Sort' }).focus();
    await userEvent.keyboard('j');
    expect(onOpen).not.toHaveBeenCalled();
    box('Select Baum').focus();
    await userEvent.keyboard('{ArrowUp}');
    expect(onOpen).toHaveBeenLastCalledWith('2');
  });

  it('loads the next page when stepping past the last loaded word', async () => {
    const onOpen = vi.fn();
    renderList(createFakeWordRepository(many(21)), {}, { activeId: '19', onOpen });
    await titles();

    await userEvent.keyboard('j');

    await waitFor(() => {
      expect(onOpen).toHaveBeenCalledExactlyOnceWith('20');
    });
    await waitFor(() => {
      expect(link('word20')).toHaveFocus();
    });
    await userEvent.keyboard('j');
    expect(onOpen).toHaveBeenCalledOnce();
  });

  it('loads more as the end of the list comes into view', async () => {
    renderList(createFakeWordRepository(many(WORD_PAGE_SIZE + 1)));
    expect(await titles()).toHaveLength(WORD_PAGE_SIZE);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();

    scrollToEnd();

    await waitFor(async () => {
      expect(await titles()).toHaveLength(WORD_PAGE_SIZE + 1);
    });
    expect(FakeObserver.live.size).toBe(0);
  });

  it('stops at a failed page and offers a button', async () => {
    const repository = createFakeWordRepository(many(WORD_PAGE_SIZE + 1));
    renderList(repository);
    await titles();
    const list = vi.spyOn(repository, 'list').mockRejectedValueOnce(new Error('offline'));

    scrollToEnd();
    expect(await screen.findByRole('alert')).toHaveTextContent('Something unexpected happened');
    scrollToEnd();
    expect(list).toHaveBeenCalledOnce();
    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(async () => {
      expect(await titles()).toHaveLength(WORD_PAGE_SIZE + 1);
    });
  });

  it('offers a button without an intersection observer', async () => {
    vi.stubGlobal('IntersectionObserver', undefined);
    renderList(createFakeWordRepository(many(WORD_PAGE_SIZE + 1)));
    await titles();

    await userEvent.click(screen.getByRole('button', { name: 'Load more' }));

    await waitFor(async () => {
      expect(await titles()).toHaveLength(WORD_PAGE_SIZE + 1);
    });
  });

  it('shows what the closed panel filters or hides, and removes it', async () => {
    useSelfCheckStore.setState({ hidden: true });
    const { onChange } = renderList(createFakeWordRepository(words), {
      status: 'new',
      difficult: true,
      tag: 'home',
    });
    const toggle = await screen.findByRole('button', { name: 'Filters (3)' });

    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.queryByRole('group', { name: 'Active filters' })).not.toBeInTheDocument();
    await userEvent.click(toggle);
    const again = screen.getByRole('group', { name: 'Active filters' });
    await userEvent.click(within(again).getByRole('button', { name: 'Remove filter: Difficult' }));
    expect(onChange).toHaveBeenLastCalledWith({ status: 'new', tag: 'home' });
    await userEvent.click(screen.getByRole('button', { name: /turn self-check off/ }));
    expect(useSelfCheckStore.getState().hidden).toBe(false);
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(onChange).toHaveBeenLastCalledWith({});
    expect(screen.queryByRole('group', { name: 'Active filters' })).not.toBeInTheDocument();
  });
});
