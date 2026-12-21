import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeEntry, makeWord } from '@/entities/word/testing';
import { createQueryWrapper } from '@/shared/testing';
import { ToastProvider } from '@/shared/ui';

import { FlashcardSession } from './flashcard-session';

// Seeds are newest first, so the queue shows the last one first.
const words = [
  makeWord({ id: '2', text: 'maison', language: 'fr', translation: 'дом' }),
  makeWord({
    id: '1',
    text: 'Haus',
    translation: 'дом',
    context: 'Das Haus ist alt.',
    entry: makeEntry({
      headword: 'Haus',
      lexemes: [
        {
          partOfSpeech: 'noun',
          senses: [
            {
              definition: 'house',
              examples: [],
              labels: [],
              synonyms: [],
              antonyms: [],
              translatedExamples: [],
            },
          ],
        },
      ],
    }),
  }),
];

function renderSession(repository: WordRepository, language?: string): void {
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <ToastProvider>
          <FlashcardSession {...(language === undefined ? {} : { language })} />
        </ToastProvider>
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
}

const cardWord = () => screen.getByRole('heading', { level: 2 });

describe('FlashcardSession', () => {
  it('shows the word, reveals the answer, and moves on after a grade', async () => {
    const repository = createFakeWordRepository(words);
    renderSession(repository);

    expect(screen.getByRole('status')).toHaveTextContent('Loading the review queue');
    expect(await screen.findByText(/Card 1 of 2/)).toHaveTextContent('0 due, 2 new');
    expect(cardWord()).toHaveTextContent('Haus');
    expect(screen.getByRole('mark')).toHaveTextContent('Haus');
    expect(screen.queryByText('дом')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Show answer/ }));
    expect(screen.getByText('дом')).toBeVisible();
    expect(screen.getByText('house')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: /^Good/ }));

    expect(await screen.findByText(/Card 2 of 2/)).toBeVisible();
    expect(cardWord()).toHaveTextContent('maison');
    await expect(repository.history('1')).resolves.toHaveLength(1);
  });

  it('works from the keyboard', async () => {
    renderSession(createFakeWordRepository(words));

    await screen.findByText(/Card 1 of 2/);
    await userEvent.keyboard(' ');
    expect(screen.getByText('дом')).toBeVisible();
    await userEvent.keyboard('3');
    expect(await screen.findByText(/Card 2 of 2/)).toBeVisible();
    await userEvent.keyboard(' ');
    await userEvent.keyboard('1');

    expect(await screen.findByText('Done: 2 words reviewed.')).toBeVisible();
  });

  it('reviews only the requested language and checks for more at the end', async () => {
    const repository = createFakeWordRepository(words);
    const queue = vi.spyOn(repository, 'queue');
    renderSession(repository, 'fr');

    await screen.findByText(/Card 1 of 1/);
    expect(cardWord()).toHaveTextContent('maison');
    await userEvent.keyboard(' ');
    await userEvent.keyboard('4');
    expect(await screen.findByText('Done: 1 word reviewed.')).toBeVisible();
    await repository.create({
      text: 'chat',
      language: 'fr',
      translation: 'кот',
      context: null,
      sourceUrl: null,
    });
    await userEvent.click(screen.getByRole('button', { name: 'Check for more' }));

    await waitFor(() => {
      expect(cardWord()).toHaveTextContent('chat');
    });
    expect(screen.getByText(/Card 1 of 1/)).toBeVisible();
    expect(queue).toHaveBeenCalledWith('fr');
  });

  it('says when there is nothing to review', async () => {
    renderSession(createFakeWordRepository());

    expect(await screen.findByText('Nothing to review right now.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Check for more' })).not.toBeInTheDocument();
  });

  it('shows an error and retries', async () => {
    const repository = createFakeWordRepository(words);
    vi.spyOn(repository, 'queue').mockRejectedValueOnce(new Error('offline'));
    renderSession(repository);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the review queue');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(/Card 1 of 2/)).toBeVisible();
  });
});
