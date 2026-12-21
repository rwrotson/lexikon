import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SessionRepositoryProvider } from '@/entities/session';
import { createFakeSessionRepository } from '@/entities/session/testing';
import { type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeEntry, makeWord } from '@/entities/word/testing';
import { NetworkError } from '@/shared/api';
import { createQueryWrapper } from '@/shared/testing';

import { CreateWordForm } from './create-word-form';
import { useLastLanguageStore } from '../model/language-store';

afterEach(() => {
  useLastLanguageStore.setState({ language: '' });
  localStorage.clear();
});

function renderForm(repository: WordRepository = createFakeWordRepository()) {
  const onCreated = vi.fn();
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <SessionRepositoryProvider value={createFakeSessionRepository()}>
        <WordRepositoryProvider value={repository}>
          <CreateWordForm onCreated={onCreated} />
        </WordRepositoryProvider>
      </SessionRepositoryProvider>
    </QueryWrapper>,
  );
  return { repository, onCreated };
}

const field = (name: string) =>
  screen.getByRole(name === 'Language' ? 'combobox' : 'textbox', { name });
async function submit() {
  const button = screen.getByRole('button', { name: 'Add word' });
  await waitFor(() => expect(button).toBeEnabled());
  await userEvent.click(button);
}

async function fillRequired(text: string, language: string, translation: string) {
  await userEvent.type(field('Word'), text);
  await userEvent.clear(field('Language'));
  await userEvent.type(field('Language'), `${language}{Enter}`);
  await userEvent.type(field('Translation'), translation);
}

describe('CreateWordForm', () => {
  it('saves a trimmed word, clears the form, and keeps the language', async () => {
    const { repository, onCreated } = renderForm();

    await fillRequired(' Haus ', 'de', ' дом ');
    await userEvent.type(field('Context'), 'Das Haus ist alt.');
    await userEvent.type(
      screen.getByRole('textbox', { name: 'Source link' }),
      'https://example.com',
    );
    await submit();

    expect(await screen.findByRole('status')).toHaveTextContent('Saved “Haus”.');
    const { words } = await repository.list({});
    expect(words).toMatchObject([
      {
        text: 'Haus',
        language: 'de',
        translation: 'дом',
        context: 'Das Haus ist alt.',
        sourceUrl: 'https://example.com',
      },
    ]);
    expect(onCreated).toHaveBeenCalledWith(words[0]);
    await waitFor(() => {
      expect(field('Word')).toHaveValue('');
    });
    expect(field('Language')).toHaveValue('German');
    expect(useLastLanguageStore.getState().language).toBe('de');
  });

  it('saves notes, tags, and own examples from the notes section', async () => {
    const { repository } = renderForm();

    await fillRequired('Haus', 'de', 'дом');
    await userEvent.click(screen.getByText('Your notes'));
    await userEvent.type(field('Notes'), ' Mnemonic ');
    await userEvent.type(field('Tags'), 'home, #house, home');
    await userEvent.type(field('Your examples'), 'Ein Haus.{Enter}{Enter} Das Haus. ');
    await submit();

    expect(await screen.findByRole('status')).toHaveTextContent('Saved “Haus”.');
    expect((await repository.list({})).words[0]).toMatchObject({
      notes: 'Mnemonic',
      tags: ['home', 'house'],
      ownExamples: ['Ein Haus.', 'Das Haus.'],
    });
    await waitFor(() => {
      expect(field('Notes')).toHaveValue('');
    });
  });

  it('fills and saves the lemma, its translation and the article for the original form', async () => {
    const repository = createFakeWordRepository();
    const entry = makeEntry({
      headword: 'Baum',
      lemma: 'Baum',
      formOf: 'plural of Baum',
      lexemes: [
        {
          partOfSpeech: 'noun',
          senses: [
            {
              definition: 'a tree',
              examples: [],
              labels: [],
              synonyms: [],
              antonyms: [],
              translatedExamples: [],
            },
          ],
        },
      ],
    });
    vi.spyOn(repository, 'lookupEntry').mockResolvedValue(entry);
    vi.spyOn(repository, 'suggestTranslation').mockImplementation(({ text, context }) =>
      Promise.resolve(
        text === 'Baum' ? (context === null ? 'дерево' : 'высокое дерево') : 'деревья',
      ),
    );
    renderForm(repository);

    await userEvent.type(field('Word'), 'Bäume');
    await userEvent.type(field('Language'), 'de{Enter}');
    expect(await screen.findByText('plural of Baum')).toBeVisible();
    expect(field('Word')).toHaveValue('Baum');
    await waitFor(() => expect(field('Translation')).toHaveValue('дерево'));
    await userEvent.type(field('Context'), 'Der Baum ist hoch.');
    await waitFor(() => expect(field('Translation')).toHaveValue('высокое дерево'));
    await submit();

    await screen.findByText('Saved “Baum”.');
    expect(repository.lookupEntry).toHaveBeenCalledTimes(1);
    expect(repository.lookupEntry).toHaveBeenCalledWith(
      'Bäume',
      'de',
      expect.any(AbortSignal),
      'ru',
    );
    expect(repository.suggestTranslation).toHaveBeenLastCalledWith(
      {
        text: 'Baum',
        sourceLanguage: 'de',
        targetLanguage: 'ru',
        context: 'Der Baum ist hoch.',
      },
      expect.any(AbortSignal),
    );
    expect((await repository.list({})).words[0]).toMatchObject({
      text: 'Baum',
      translation: 'высокое дерево',
      entry,
    });
  });

  it('ignores a late response for a previous word and keeps a manual translation', async () => {
    const repository = createFakeWordRepository();
    const lateEntry = Promise.withResolvers<Awaited<ReturnType<WordRepository['lookupEntry']>>>();
    const lookup = vi
      .spyOn(repository, 'lookupEntry')
      .mockReturnValueOnce(lateEntry.promise)
      .mockResolvedValue(null);
    const lateTranslation = Promise.withResolvers<string>();
    const translate = vi
      .spyOn(repository, 'suggestTranslation')
      .mockReturnValueOnce(lateTranslation.promise);
    renderForm(repository);

    await userEvent.type(field('Word'), 'Bäume');
    await userEvent.type(field('Language'), 'de{Enter}');
    await waitFor(() => {
      expect(lookup).toHaveBeenCalledTimes(1);
    });
    expect(translate).toHaveBeenCalledTimes(1);
    await userEvent.type(field('Translation'), 'ручной');
    await userEvent.clear(field('Word'));
    await userEvent.type(field('Word'), 'Haus');
    lateEntry.resolve(makeEntry({ headword: 'Baum', lemma: 'Baum' }));
    lateTranslation.resolve('деревья');

    expect(await screen.findByText('No dictionary entry found.')).toBeVisible();
    expect(field('Word')).toHaveValue('Haus');
    expect(field('Translation')).toHaveValue('ручной');
  });

  it('looks up only after a language is confirmed', async () => {
    const repository = createFakeWordRepository();
    const lookup = vi.spyOn(repository, 'lookupEntry');
    renderForm(repository);

    await userEvent.type(field('Word'), 'Haus');
    await userEvent.type(field('Language'), 'de');
    await new Promise((resolve) => setTimeout(resolve, 800));
    expect(lookup).not.toHaveBeenCalled();
    await userEvent.tab();

    await waitFor(() => {
      expect(lookup).toHaveBeenCalledWith('Haus', 'de', expect.any(AbortSignal), 'ru');
    });
  });

  it('lists the languages of saved words first and works without them', async () => {
    renderForm(createFakeWordRepository([makeWord({ id: '1', text: 'flâner', language: 'fr' })]));

    await userEvent.click(field('Language'));

    await waitFor(() => {
      expect(screen.getAllByRole('option')[0]).toHaveTextContent('French');
    });
  });

  it('keeps the language field usable when the overview fails', async () => {
    const repository = createFakeWordRepository();
    vi.spyOn(repository, 'overview').mockRejectedValue(new Error('offline'));
    renderForm(repository);

    await userEvent.type(field('Language'), 'germ{Enter}');

    expect(field('Language')).toHaveValue('German');
  });

  it('starts with the last language', () => {
    useLastLanguageStore.setState({ language: 'fr' });
    renderForm();

    expect(field('Language')).toHaveValue('French');
  });

  it('saves blank optional fields as empty', async () => {
    const { repository } = renderForm();

    await fillRequired('Haus', 'de', 'дом');
    await submit();

    await screen.findByText('Saved “Haus”.');
    expect((await repository.list({})).words[0]).toMatchObject({ context: null, sourceUrl: null });
  });

  it('validates the fields', async () => {
    const { repository } = renderForm();

    await userEvent.type(field('Language'), 'Klingonish{Enter}');
    await userEvent.type(screen.getByRole('textbox', { name: 'Source link' }), 'example');
    await submit();

    expect(await screen.findByText('Enter the word')).toBeVisible();
    expect(screen.getByText('Use a language code such as de, fr, or pt-BR')).toBeVisible();
    expect(screen.getByText('Enter a translation')).toBeVisible();
    expect(screen.getByText('Enter a full link such as https://example.com')).toBeVisible();
    expect((await repository.list({})).words).toEqual([]);
  });

  it('reports a duplicate and keeps the input', async () => {
    renderForm(createFakeWordRepository([makeWord({ id: '1', text: 'Haus', language: 'de' })]));

    await fillRequired('haus', 'de', 'дом');
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent('“haus” is already in your words');
    expect(field('Word')).toHaveValue('haus');
  });

  it('reports other failures', async () => {
    const repository = createFakeWordRepository();
    vi.spyOn(repository, 'create').mockRejectedValue(new NetworkError(new TypeError('offline')));
    renderForm(repository);

    await fillRequired('Haus', 'de', 'дом');
    await submit();

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');
  });
});
