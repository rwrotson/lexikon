import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { createQueryWrapper } from '@/shared/testing';

import { LanguageDecks } from './language-decks';

const DAY_MS = 86_400_000;
const inHours = (hours: number): string =>
  new Date(Date.now() + (hours * DAY_MS) / 24).toISOString();

function renderDecks(repository: WordRepository): void {
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <LanguageDecks
          renderStartLink={(language, label) => (
            <a href={`/review?${language ?? 'all'}`}>{label}</a>
          )}
          renderAddLink={(label) => <a href="/words/new">{label}</a>}
        />
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
}

describe('LanguageDecks', () => {
  it('offers to start everything and each language with words waiting', async () => {
    renderDecks(
      createFakeWordRepository([
        makeWord({ id: '1', status: 'mature', dueAt: inHours(-1) }),
        makeWord({ id: '2' }),
        makeWord({ id: '3' }),
        makeWord({ id: '4', language: 'fr', status: 'learning', dueAt: inHours(2) }),
        makeWord({ id: '5', language: 'en', status: 'mature', dueAt: inHours(72) }),
      ]),
    );

    expect(await screen.findByText('3 words waiting')).toBeVisible();
    expect(screen.getByText('1 due and 2 new.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Start review' })).toHaveAttribute(
      'href',
      '/review?all',
    );
    const german = screen.getByRole('article', { name: 'German' });
    expect(german).toHaveTextContent('Due1New2');
    expect(german).toHaveTextContent('33% mature, 1 of 3 words');
    expect(within(german).getByRole('link', { name: 'Review German' })).toHaveAttribute(
      'href',
      '/review?de',
    );
    const french = screen.getByRole('article', { name: 'French' });
    expect(french).toHaveTextContent('Caught up. 1 word will be due within 24 hours.');
    expect(within(french).queryByRole('link')).not.toBeInTheDocument();
    const english = screen.getByRole('article', { name: 'English' });
    expect(english).toHaveTextContent('100% mature, 1 of 1 word');
    expect(english).toHaveTextContent('Caught up. Nothing is due within 24 hours.');
  });

  it('has no start action when nothing is waiting', async () => {
    renderDecks(
      createFakeWordRepository([makeWord({ id: '1', status: 'learning', dueAt: inHours(2) })]),
    );

    expect(await screen.findByText('All caught up')).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('invites to add the first word', async () => {
    renderDecks(createFakeWordRepository());

    expect(await screen.findByText('No words yet')).toBeVisible();
    expect(screen.getByText(/Lexikon for macOS/)).toBeVisible();
    expect(screen.getByRole('link', { name: 'Add your first word' })).toHaveAttribute(
      'href',
      '/words/new',
    );
    expect(screen.queryByRole('heading', { name: 'Languages' })).not.toBeInTheDocument();
  });

  it('shows an error and retries', async () => {
    const repository = createFakeWordRepository();
    vi.spyOn(repository, 'overview').mockRejectedValueOnce(new Error('offline'));
    renderDecks(repository);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load your words');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('No words yet')).toBeVisible();
  });
});
