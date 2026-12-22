import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeEntry, makeWord } from '@/entities/word/testing';
import { NetworkError } from '@/shared/api';
import { createQueryWrapper } from '@/shared/testing';
import { ToastProvider } from '@/shared/ui';

import { WordDetails } from './word-details';

const haus = makeWord({
  id: '1',
  text: 'Haus',
  translation: 'дом',
  context: 'Das Haus ist alt.',
  sourceApp: 'Safari',
  sourceUrl: 'https://example.com/haus',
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
});

function renderDetails(repository: WordRepository, wordId = '1') {
  const onDeleted = vi.fn();
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <ToastProvider>
          <WordDetails wordId={wordId} onDeleted={onDeleted} />
        </ToastProvider>
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
  return { onDeleted };
}

describe('WordDetails', () => {
  it('shows the word, its details, entry, and review history', async () => {
    const repository = createFakeWordRepository([haus]);
    await repository.review('1', 'good', 'flashcard');
    renderDetails(repository);

    expect(screen.getByRole('status')).toHaveTextContent('Loading word');
    expect(await screen.findByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
    expect(screen.getByText('дом')).toBeVisible();
    expect(screen.getByRole('mark')).toHaveTextContent('Haus');
    expect(screen.getByText('Safari')).toBeVisible();
    expect(screen.getByRole('link', { name: 'https://example.com/haus' })).toBeVisible();
    expect(screen.getByText('Learning')).toBeVisible();
    expect(screen.getByRole('region', { name: 'Dictionary' })).toHaveTextContent('house');
    const history = screen.getByRole('region', { name: 'Review history' });
    expect(await within(history).findByText('Flashcard: Good')).toBeVisible();
  });

  it('leaves out missing optional details', async () => {
    renderDetails(createFakeWordRepository([makeWord({ id: '1' })]));

    expect(await screen.findByText('Not reviewed yet.')).toBeVisible();
    expect(screen.queryByText('Context')).not.toBeInTheDocument();
    expect(screen.queryByText('Source')).not.toBeInTheDocument();
    const dictionary = screen.getByRole('region', { name: 'Dictionary' });
    expect(
      within(dictionary).getByRole('button', { name: 'Refresh from dictionary' }),
    ).toBeVisible();
  });

  it('refreshes a card without an entry', async () => {
    const repository = createFakeWordRepository([{ ...haus, entry: null }]);
    renderDetails(repository);

    await userEvent.click(await screen.findByRole('button', { name: 'Refresh from dictionary' }));

    const dictionary = screen.getByRole('region', { name: 'Dictionary' });
    expect(await within(dictionary).findByRole('heading', { name: 'Haus' })).toBeVisible();
  });

  it('keeps the previous entry when refresh fails', async () => {
    const repository = createFakeWordRepository([haus]);
    vi.spyOn(repository, 'refreshDictionary').mockRejectedValueOnce(new NetworkError('offline'));
    renderDetails(repository);

    await userEvent.click(await screen.findByRole('button', { name: 'Refresh from dictionary' }));

    const dictionary = screen.getByRole('region', { name: 'Dictionary' });
    expect(await within(dictionary).findByRole('alert')).toHaveTextContent(
      'Could not reach the server',
    );
    expect(within(dictionary).getByText('house')).toBeVisible();
  });

  it('shows related terms after refreshing the dictionary', async () => {
    const repository = createFakeWordRepository([haus]);
    vi.spyOn(repository, 'refreshDictionary').mockImplementation(() => {
      const updated = { ...haus, entry: makeEntry({ headword: 'Haus', related: ['hausen'] }) };
      vi.spyOn(repository, 'get').mockResolvedValue(updated);
      return Promise.resolve(updated);
    });
    renderDetails(repository);

    await userEvent.click(await screen.findByRole('button', { name: 'Refresh from dictionary' }));

    expect(await screen.findByText('hausen')).toBeVisible();
    expect(screen.getByText('Related terms')).toBeVisible();
  });

  it('edits the word in place', async () => {
    renderDetails(createFakeWordRepository([haus]));

    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    const translation = screen.getByRole('textbox', { name: 'Translation' });
    await userEvent.clear(translation);
    await userEvent.type(translation, 'здание');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('здание')).toBeVisible();
    expect(screen.queryByRole('form')).not.toBeInTheDocument();
  });

  it('cancels editing', async () => {
    renderDetails(createFakeWordRepository([haus]));

    await userEvent.click(await screen.findByRole('button', { name: 'Edit' }));
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.getByRole('button', { name: 'Edit' })).toBeVisible();
  });

  it('deletes the word', async () => {
    const { onDeleted } = renderDetails(createFakeWordRepository([haus]));

    await userEvent.click(await screen.findByRole('button', { name: 'Delete word' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledOnce();
    });
  });

  it('reports a missing word without a retry', async () => {
    renderDetails(createFakeWordRepository(), 'missing');

    expect(await screen.findByRole('alert')).toHaveTextContent('Word not found');
    expect(screen.queryByRole('button', { name: 'Try again' })).not.toBeInTheDocument();
  });

  it('retries a failed load and a failed history', async () => {
    const repository = createFakeWordRepository([haus]);
    vi.spyOn(repository, 'get').mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(repository, 'history').mockRejectedValueOnce(new Error('offline'));
    renderDetails(repository);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the word');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load the review history');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Not reviewed yet.')).toBeVisible();
  });

  it('shows own notes, tags, and examples, and the entry header', async () => {
    renderDetails(
      createFakeWordRepository([
        makeWord({
          id: '1',
          text: 'Haus',
          notes: 'Plural takes an umlaut.',
          tags: ['home'],
          ownExamples: ['Wir bleiben zu Hause.'],
          entryEdited: true,
          entry: makeEntry({
            headword: 'Haus',
            pronunciations: [{ ipa: '/haʊ̯s/', region: null, audioUrl: null }],
            grammar: { gender: 'neuter', forms: [{ form: 'das Haus', tags: [] }] },
            frequency: { source: 'wordfreq', band: 'very_common', zipf: 5.6 },
          }),
        }),
      ]),
    );

    expect(await screen.findByText('Plural takes an umlaut.')).toBeVisible();
    expect(screen.getByRole('list', { name: 'Tags' })).toHaveTextContent('#home');
    expect(screen.getByText('Wir bleiben zu Hause.')).toBeVisible();
    expect(screen.getByText('frequency: very common')).toBeVisible();
    expect(screen.getByText('/haʊ̯s/')).toBeVisible();
    expect(screen.getByText('neuter · das Haus')).toBeVisible();
    expect(screen.getByText(/Edited by hand/)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Refresh from dictionary' }),
    ).not.toBeInTheDocument();
  });
});
