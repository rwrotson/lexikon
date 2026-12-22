import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WordNotFoundError, type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeEntry, makeWord } from '@/entities/word/testing';
import { createQueryWrapper, FakeSpeech, voice } from '@/shared/testing';
import { ToastProvider } from '@/shared/ui';

import { ReviewSession, type ReviewSessionProps, type ReviewSetup } from './review-session';
import { useSetupStore } from '../model/setup-store';

const DAY_MS = 86_400_000;
const later = new Date(Date.now() + 5 * DAY_MS).toISOString();
const entry = makeEntry({
  headword: 'Haus',
  lexemes: [
    {
      partOfSpeech: 'noun',
      senses: [
        {
          definition: 'building',
          examples: [],
          labels: [],
          synonyms: [],
          antonyms: [],
          translatedExamples: [],
        },
      ],
    },
  ],
  pronunciations: [{ ipa: '/haʊ̯s/', region: null, audioUrl: null }],
  grammar: { gender: 'neuter', forms: [{ form: 'des Hauses', tags: [] }] },
});
const haus = makeWord({
  id: '1',
  text: 'Haus',
  translation: 'дом',
  context: 'Das Haus und des Hauses Tür.',
  sourceApp: 'Safari',
  entry,
});
const flaner = makeWord({ id: '2', text: 'flâner', language: 'fr', translation: 'бродить' });
// Seeds are newest first, so the queue starts with the last one.
const words = [flaner, haus];

type Props = Partial<Omit<ReviewSessionProps, 'onSetupChange' | 'renderWordLink'>>;

function Page({ language, exercise, ...props }: Props): ReactNode {
  const [setup, setSetup] = useState<ReviewSetup>({ language, exercise });
  return (
    <ReviewSession
      {...props}
      {...setup}
      onSetupChange={setSetup}
      renderWordLink={(word) => <a href={`/words/${word.id}`}>{word.text}</a>}
    />
  );
}

function renderReview(repository: WordRepository, props: Props = {}) {
  const QueryWrapper = createQueryWrapper();
  return render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <ToastProvider>
          <Page {...props} />
        </ToastProvider>
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
}

async function start(repository: WordRepository, props: Props = {}) {
  const view = renderReview(repository, props);
  await userEvent.click(await screen.findByRole('button', { name: 'Start review' }));
  await screen.findByRole('region', { name: 'Review session' });
  return view;
}

const cardWord = () => screen.getByRole('heading', { level: 2 });
const press = (keys: string) => userEvent.keyboard(keys);

afterEach(() => {
  useSetupStore.setState(useSetupStore.getInitialState());
  localStorage.clear();
});

describe('start screen', () => {
  it('describes the session and remembers its setup', async () => {
    const repository = createFakeWordRepository(words);
    const { unmount } = renderReview(repository);

    expect(await screen.findByText('2 words')).toBeVisible();
    expect(screen.getByText('0 due and 2 new.')).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Flashcard' })).toBeChecked();
    await userEvent.click(screen.getByRole('radio', { name: /French/ }));
    expect(screen.getByText('1 word')).toBeVisible();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Review · French');
    await userEvent.click(screen.getByRole('radio', { name: 'All languages' }));
    await userEvent.click(screen.getByRole('radio', { name: 'Typing' }));
    await userEvent.click(screen.getByRole('radio', { name: '50' }));
    unmount();

    renderReview(repository);
    expect(await screen.findByRole('radio', { name: 'Typing' })).toBeChecked();
    expect(screen.getByRole('radio', { name: '50' })).toBeChecked();
  });

  it('says how many words wait beyond the session', async () => {
    const many = Array.from({ length: 25 }, (_, index) => makeWord({ id: String(index) }));
    renderReview(createFakeWordRepository(many));

    expect(await screen.findByText('0 due and 10 new, out of 25 waiting.')).toBeVisible();
  });

  it('offers nothing to start without words', async () => {
    const soon = new Date(Date.now() + DAY_MS / 2).toISOString();
    renderReview(
      createFakeWordRepository([{ ...haus, status: 'learning', intervalDays: 6, dueAt: soon }]),
    );

    expect(await screen.findByText('All caught up')).toBeVisible();
    expect(screen.getByText('1 word will be due within 24 hours.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Start review' })).not.toBeInTheDocument();
  });

  it('recovers from failures', async () => {
    const repository = createFakeWordRepository(words);
    vi.spyOn(repository, 'overview').mockRejectedValueOnce(new Error('offline'));
    const queue = vi.spyOn(repository, 'queue').mockRejectedValueOnce(new Error('offline'));
    renderReview(repository);

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Start review' }));
    expect(await screen.findByRole('alert')).toBeVisible();

    queue.mockResolvedValueOnce({ words: [], due: 0, new: 0 });
    await userEvent.click(screen.getByRole('button', { name: 'Start review' }));
    expect(await screen.findByText('No words were found for this session.')).toBeVisible();
  });

  it('describes chosen words instead of offering a language', async () => {
    renderReview(
      createFakeWordRepository([
        flaner,
        { ...haus, status: 'learning', intervalDays: 6, dueAt: later },
      ]),
      { ids: ['1', '2'] },
    );

    expect(await screen.findByText('2 chosen words')).toBeVisible();
    expect(screen.getByText(/1 answer will count towards the schedule, 1 will be/)).toBeVisible();
    expect(screen.queryByRole('radio', { name: 'All languages' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio', { name: '20' })).not.toBeInTheDocument();
  });

  it('describes difficult words', async () => {
    const repository = createFakeWordRepository(words);
    renderReview(repository, { difficult: true }).unmount();
    await repository.review('1', 'again', 'typing');
    await repository.review('1', 'again', 'typing');
    renderReview(repository, { difficult: true });

    expect(await screen.findByText('1 difficult word')).toBeVisible();
    expect(screen.getByText(/this is practice/)).toBeVisible();
  });

  it('explains empty selections', async () => {
    renderReview(createFakeWordRepository(words), { difficult: true }).unmount();
    const { unmount } = renderReview(createFakeWordRepository(words), { difficult: true });
    expect(await screen.findByText('No word has been forgotten often lately.')).toBeVisible();
    unmount();

    renderReview(createFakeWordRepository(words), { ids: ['9'] });
    expect(await screen.findByText(/no longer in your dictionary/)).toBeVisible();
  });
});

describe('flashcards', () => {
  it('shows the word, then the answer, and goes on after a grade', async () => {
    const repository = createFakeWordRepository(words);
    await start(repository);

    expect(screen.getByText('0 of 2 done')).toBeVisible();
    expect(screen.getByRole('article', { name: 'Flashcard' })).toHaveFocus();
    expect(cardWord()).toHaveTextContent('Haus');
    expect(screen.getAllByRole('mark')[0]).toHaveTextContent('Haus');
    expect(screen.queryByText('дом')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /Show answer/ }));
    expect(screen.getByRole('group', { name: 'Translation' })).toHaveFocus();
    expect(screen.getByText('дом')).toBeVisible();
    expect(screen.getByRole('complementary')).toHaveTextContent('building');
    await userEvent.click(screen.getByRole('button', { name: /^Good.*1 day/ }));

    expect(await screen.findByText('1 of 2 done')).toBeVisible();
    expect(cardWord()).toHaveTextContent('flâner');
    await expect(repository.history('1')).resolves.toMatchObject([
      { exerciseType: 'flashcard', score: 4 },
    ]);
  });

  it('hides the context until the answer when asked to', async () => {
    await start(createFakeWordRepository([haus]), { showContextBeforeAnswer: false });

    expect(screen.queryByRole('mark')).not.toBeInTheDocument();
    await press(' ');
    expect(screen.getAllByRole('mark')[0]).toHaveTextContent('Haus');
  });

  it('returns a forgotten word until it is recalled and records it once', async () => {
    const repository = createFakeWordRepository(words);
    await start(repository);

    await press(' 1');
    expect(await screen.findByText('0 of 2 done')).toBeVisible();
    await waitFor(() => {
      expect(cardWord()).toHaveTextContent('flâner');
    });
    expect(screen.getByRole('status')).toHaveTextContent('This word comes back later');
    await press(' {Enter}');

    await screen.findByText('1 of 2 done');
    expect(screen.getByText('Repeat')).toBeVisible();
    await press(' ');
    expect(screen.getByRole('button', { name: /^Good/ })).toHaveAccessibleName('Good 3');
    await press('1');
    expect(cardWord()).toHaveTextContent('Haus');
    await press(' 4');

    expect(await screen.findByText('50%')).toBeVisible();
    expect(screen.getByText('1 of 2 words recalled at the first try.')).toBeVisible();
    expect(screen.getByRole('link', { name: 'Haus' })).toHaveAttribute('href', '/words/1');
    expect(await screen.findByText('2 words will be due within 24 hours.')).toBeVisible();
    await expect(repository.history('1')).resolves.toMatchObject([{ score: 1 }]);
  });
});

describe('typed exercises', () => {
  it('asks for the word without showing it and suggests a grade', async () => {
    const repository = createFakeWordRepository(words);
    const { container } = await start(repository, { exercise: 'typing' });

    const input = screen.getByRole('textbox', { name: 'Type the word in German' });
    expect(input).toHaveFocus();
    expect(cardWord()).toHaveTextContent('дом');
    expect(screen.getByText('noun, neuter')).toBeVisible();
    expect(container.innerHTML).not.toMatch(/haus|haʊ/i);

    await press(
      '1 haus{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}{Backspace}hAUS{Enter}',
    );
    expect(screen.getByRole('group', { name: 'Correct' })).toHaveFocus();
    expect(cardWord()).toHaveTextContent('Haus');
    await press('{Enter}');

    await screen.findByRole('textbox', { name: 'Type the word in French' });
    await press('flaner{Enter}');
    const result = screen.getByRole('group', { name: /Almost: check the accents/ });
    expect(result).toHaveTextContent('You typed flaner, the word is flâner');
    expect(within(result).getByText('â')).toBeVisible();
    await press('{Enter}');

    expect(await screen.findByText('100%')).toBeVisible();
    await expect(repository.history('1')).resolves.toMatchObject([
      { exerciseType: 'typing', score: 4 },
    ]);
    await expect(repository.history('2')).resolves.toMatchObject([{ score: 3 }]);
  });

  it('takes an empty answer as unknown and a wrong one as forgotten', async () => {
    await start(createFakeWordRepository([haus]), { exercise: 'typing' });

    await userEvent.click(screen.getByRole('button', { name: /I don’t know/ }));
    expect(screen.getByRole('group', { name: /Here is the word/ })).toBeVisible();
    await press('{Enter}');
    await screen.findByText('Repeat');
    await press('Maus{Enter}');
    expect(screen.getByRole('group', { name: /Not quite/ })).toHaveTextContent('You typed Maus');
    await press('3');

    expect(await screen.findByText('0%')).toBeVisible();
  });

  it('asks for a gap in the context and falls back to a flashcard', async () => {
    const { container } = await start(createFakeWordRepository(words), { exercise: 'cloze' });

    expect(cardWord()).toHaveTextContent('Das blank und des hidden Tür.');
    expect(screen.getByText('дом')).toBeVisible();
    expect(container.innerHTML).not.toMatch(/haus/i);
    await press('Haus{Enter}{Enter}');

    expect(await screen.findByRole('article', { name: 'Flashcard' })).toBeVisible();
    expect(screen.getByText('No saved sentence, so this is a flashcard.')).toBeVisible();
  });

  it('plays the word and shows nothing else', async () => {
    const speech = FakeSpeech.install([voice('de-DE')]);
    const { container } = await start(createFakeWordRepository([haus]), { exercise: 'listening' });

    expect(speech.spoken).toEqual(['', 'Haus']);
    expect(container.innerHTML).not.toMatch(/haus|haʊ|дом/i);
    await userEvent.click(screen.getByRole('button', { name: 'Play the word' }));
    expect(speech.spoken).toHaveLength(3);
    speech.cancel.mockClear();
    await userEvent.type(screen.getByRole('textbox'), 'Haus{Enter}');

    expect(speech.cancel).toHaveBeenCalled();
    expect(screen.getByText('дом')).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'Play the word' }));
    expect(speech.spoken).toHaveLength(4);
  });

  it('goes on as a flashcard when playback fails', async () => {
    const speech = FakeSpeech.install([voice('de-DE')]);
    speech.outcome = 'synthesis-failed';
    const repository = createFakeWordRepository([haus]);
    await start(repository, { exercise: 'listening' });

    expect(await screen.findByRole('alert')).toHaveTextContent('The word did not play');
    await userEvent.click(screen.getByRole('button', { name: 'Show as a flashcard' }));
    expect(cardWord()).toHaveTextContent('Haus');
    await press(' 3');

    await screen.findByText('100%');
    await expect(repository.history('1')).resolves.toMatchObject([{ exerciseType: 'flashcard' }]);
  });
});

describe('practice and undo', () => {
  it('leaves the schedule of words that are not due', async () => {
    const repository = createFakeWordRepository([
      { ...haus, status: 'learning', intervalDays: 6, dueAt: later },
    ]);
    await start(repository, { ids: ['1'] });

    expect(screen.getByText('Practice')).toBeVisible();
    await press(' 1 ');
    expect(screen.getByText('Repeat')).toBeVisible();
    await press('3');

    expect(await screen.findByText(/schedule has not changed/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /more new/ })).not.toBeInTheDocument();
    await expect(repository.history('1')).resolves.toEqual([]);
    await expect(repository.get('1')).resolves.toMatchObject({ dueAt: later });

    // Practice answers can be undone too; a Cyrillic layout reports another character.
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'г', code: 'KeyU', bubbles: true }),
    );
    expect(await screen.findByRole('group', { name: 'Translation' })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Answer undone.');
  });

  it('undoes the final answer from the results and lets it be graded again', async () => {
    const repository = createFakeWordRepository([haus]);
    await start(repository, { exercise: 'typing' });
    await press('Maus{Enter}4');
    await screen.findByText('100%');

    await userEvent.click(screen.getByRole('button', { name: /^Undo/ }));

    expect(await screen.findByRole('group', { name: /Not quite/ })).toHaveTextContent('Maus');
    expect(screen.getByText('0 of 1 done')).toBeVisible();
    expect(screen.queryByRole('button', { name: /^Undo/ })).not.toBeInTheDocument();
    await expect(repository.history('1')).resolves.toEqual([]);
    await press('2');
    await screen.findByText('100%');
    await expect(repository.history('1')).resolves.toMatchObject([{ score: 3 }]);
  });

  it('keeps the session after a failed undo and forgets one that expired', async () => {
    const repository = createFakeWordRepository([haus]);
    await start(repository);
    await press(' 3');
    await screen.findByText('100%');
    vi.spyOn(repository, 'undoReview').mockRejectedValueOnce(new Error('offline'));

    await press('u');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not undo the answer');
    expect(screen.getByText('100%')).toBeVisible();

    // Another tab answered the word meanwhile.
    await repository.review('1', 'good', 'flashcard');
    await userEvent.click(screen.getByRole('button', { name: /^Undo/ }));
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: /^Undo/ })).not.toBeInTheDocument();
    });
    expect(screen.getByText('100%')).toBeVisible();
  });

  it('sends one request for repeated keys and keeps the card when it fails', async () => {
    const repository = createFakeWordRepository([haus]);
    const saving = Promise.withResolvers<never>();
    const review = vi.spyOn(repository, 'review').mockReturnValueOnce(saving.promise);
    await start(repository);

    await press(' 34{Enter}u');
    expect(review).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: /^Good/ })).toBeDisabled();
    saving.reject(new Error('offline'));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the answer');
    expect(screen.getByText('дом')).toBeVisible();
    await press('3');
    expect(await screen.findByText('100%')).toBeVisible();
    expect(review).toHaveBeenCalledTimes(2);
  });

  it('goes on without a word deleted meanwhile', async () => {
    const repository = createFakeWordRepository([haus]);
    vi.spyOn(repository, 'review').mockRejectedValueOnce(new WordNotFoundError('1'));
    await start(repository);
    await press(' 3');

    expect(await screen.findByText('No words were reviewed.')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('This word was deleted');
  });
});

describe('results', () => {
  it('continues with new words although others are due, then returns to the start', async () => {
    const repository = createFakeWordRepository([
      ...Array.from({ length: 12 }, (_, index) =>
        makeWord({ id: `n${String(index)}`, text: `neu${String(index)}` }),
      ),
      ...Array.from({ length: 11 }, (_, index) =>
        makeWord({ id: `d${String(index)}`, text: `alt${String(index)}`, status: 'learning' }),
      ),
    ]);
    useSetupStore.setState({ size: 10 });
    await start(repository);
    for (let index = 0; index < 10; index += 1) {
      await screen.findByText(`${String(index)} of 10 done`);
      await press(' 3');
    }

    expect(await screen.findByText(/^1 word still due now, 0 more within/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: '10 more new words' }));
    expect(await screen.findByText('0 of 10 done')).toBeVisible();
    expect(cardWord()).toHaveTextContent(/neu/);
  });

  it('returns to the start screen and explains a missing forecast', async () => {
    const repository = createFakeWordRepository([haus]);
    await start(repository);
    vi.spyOn(repository, 'overview').mockRejectedValueOnce(new Error('offline'));
    await press(' 3');

    expect(await screen.findByRole('heading', { name: 'Session finished' })).toHaveFocus();
    expect(await screen.findByText(/Could not check|due within 24 hours/)).toBeVisible();
    await userEvent.click(screen.getByRole('button', { name: 'New session' }));
    expect(await screen.findByText('All caught up')).toBeVisible();
  });
});
