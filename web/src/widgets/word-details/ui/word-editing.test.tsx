import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createRef } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { type Word, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeEntry, makeWord } from '@/entities/word/testing';
import type { EditGuard } from '@/features/edit-word';
import { createQueryWrapper } from '@/shared/testing';
import { ToastProvider } from '@/shared/ui';

import { type Relations, WordDetails } from './word-details';

const haus = makeWord({
  id: '1',
  text: 'Haus',
  translation: 'дом',
  context: 'Das Haus ist alt.',
  sourceUrl: 'https://example.com',
});

function renderDetails(words: Word[] = [haus], relations?: Relations) {
  const repository = createFakeWordRepository(words);
  const update = vi.spyOn(repository, 'update');
  const guard = createRef<EditGuard | null>();
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <ToastProvider>
          <WordDetails wordId="1" onDeleted={vi.fn()} editGuardRef={guard} relations={relations} />
        </ToastProvider>
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
  return { repository, update, guard };
}

const press = async (name: string | RegExp) =>
  userEvent.click(await screen.findByRole('button', { name }));
const field = (name: string) => screen.getByRole('textbox', { name });
const noField = () => waitFor(() => expect(screen.queryByRole('textbox')).not.toBeInTheDocument());

describe('editing a word in place', () => {
  it('saves on Enter once and returns focus to the trigger', async () => {
    const { update } = renderDetails();

    await press('Edit translation');
    expect(field('Translation')).toHaveFocus();
    await userEvent.clear(field('Translation'));
    await userEvent.type(field('Translation'), ' здание {Enter}');

    await noField();
    expect(screen.getByText('здание')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit translation' })).toHaveFocus();
    expect(update).toHaveBeenCalledExactlyOnceWith('1', { translation: 'здание' });
  });

  it('saves when the field is left, without taking the focus back', async () => {
    const { update } = renderDetails();

    await press('Add notes');
    await userEvent.type(field('Notes'), 'Mnemonic');
    await userEvent.click(screen.getByRole('heading', { name: 'Details' }));

    await noField();
    expect(screen.getByText('Mnemonic')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Edit notes' })).not.toHaveFocus();
    expect(update).toHaveBeenCalledOnce();
  });

  it('leaves an unchanged field without saving', async () => {
    const { update } = renderDetails();

    await press('Edit context');
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();
    await userEvent.tab();

    await noField();
    expect(update).not.toHaveBeenCalled();
  });

  it('discards on Escape and on Cancel', async () => {
    const { update } = renderDetails();

    await press('Edit translation');
    await userEvent.type(field('Translation'), 'x{Escape}');
    await noField();
    expect(screen.getByRole('button', { name: 'Edit translation' })).toHaveFocus();

    await press('Edit translation');
    await userEvent.type(field('Translation'), 'x');
    await press('Cancel');

    await noField();
    expect(screen.getByText('дом')).toBeVisible();
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    ['Control', '{Control>}{Enter}{/Control}'],
    ['Command', '{Meta>}{Enter}{/Meta}'],
  ])('saves a multi-line field on %s and Enter', async (_key, chord) => {
    const { update } = renderDetails();

    await press('Add examples');
    await userEvent.type(field('Your examples'), 'Eins{Enter}{Enter}Zwei ');
    expect(update).not.toHaveBeenCalled();
    await userEvent.keyboard(chord);

    await noField();
    expect(update).toHaveBeenCalledExactlyOnceWith('1', { ownExamples: ['Eins', 'Zwei'] });
  });

  it('saves tags, the source link, and the word, and clears a field', async () => {
    const { repository } = renderDetails();

    await press('Add tags');
    await userEvent.type(field('Tags'), '#home, zeit, home{Enter}');
    await noField();
    await press('Edit source link');
    await userEvent.clear(field('Source link'));
    await press('Save');
    await noField();
    expect(screen.getByRole('button', { name: 'Add source link' })).toHaveFocus();
    await press('Edit word');
    expect(screen.getByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
    await userEvent.type(field('Word'), 'e{Enter}');
    await noField();

    await expect(repository.get('1')).resolves.toMatchObject({
      text: 'Hause',
      sourceUrl: null,
      tags: ['home', 'zeit'],
      entry: null,
    });
  });

  it('keeps invalid text open and opens no other field', async () => {
    const { update } = renderDetails();

    await press('Edit translation');
    await userEvent.clear(field('Translation'));
    await press('Add notes');

    expect(await screen.findByText('Enter a translation')).toBeVisible();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    await waitFor(() => expect(field('Translation')).toHaveFocus());
    expect(update).not.toHaveBeenCalled();
  });

  it('saves the open field before opening the next one', async () => {
    const { update } = renderDetails();

    await press('Edit translation');
    await userEvent.type(field('Translation'), 'а');
    await press('Add notes');

    expect(await screen.findByRole('textbox', { name: 'Notes' })).toHaveFocus();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(update).toHaveBeenCalledOnce();
  });

  it('keeps the typed text when saving fails, then saves on a retry', async () => {
    const { repository, update } = renderDetails([haus, makeWord({ id: '2', text: 'Baum' })]);

    await press('Edit word');
    await userEvent.clear(field('Word'));
    await userEvent.type(field('Word'), 'baum{Enter}');
    expect(await screen.findByText('“baum” is already in your words')).toBeVisible();
    expect(field('Word')).toHaveValue('baum');

    update.mockRejectedValueOnce(new Error('boom'));
    await userEvent.type(field('Word'), 's{Enter}');
    expect(await screen.findByText(/Something unexpected happened/)).toBeVisible();

    await press('Save');
    await noField();
    await expect(repository.get('1')).resolves.toMatchObject({ text: 'baums' });
  });

  it('guards unsaved text for the page', async () => {
    const { guard } = renderDetails();

    await press('Edit translation');
    expect(guard.current?.isDirty()).toBe(false);
    await userEvent.clear(field('Translation'));
    expect(guard.current?.isDirty()).toBe(true);
    await expect(guard.current?.flush()).resolves.toBe(false);
    await userEvent.type(field('Translation'), 'изба');

    await expect(guard.current?.flush()).resolves.toBe(true);
    await noField();
  });

  it('opens the translation on E and the delete dialog on Delete', async () => {
    renderDetails();
    await screen.findByRole('heading', { level: 1 });

    await userEvent.keyboard('{Backspace}');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await userEvent.keyboard('e');
    expect(await screen.findByRole('textbox', { name: 'Translation' })).toHaveValue('дом');
    await userEvent.keyboard('e{Delete}');
    expect(field('Translation')).toHaveValue('домe');
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await noField();
    await userEvent.keyboard('{Delete}');

    expect(await screen.findByRole('alertdialog')).toBeVisible();
    await userEvent.keyboard('e');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
  });
});

const entry = makeEntry({
  headword: 'Haus',
  lexemes: [
    {
      partOfSpeech: 'noun',
      senses: [
        {
          definition: 'house',
          examples: [],
          labels: [],
          synonyms: ['Heim'],
          antonyms: ['Zelt'],
          translatedExamples: [],
        },
      ],
    },
  ],
  synonyms: ['Gebäude'],
  derived: ['Häuser'],
  collocations: ['zu Hause sein'],
});

const relations: Relations = {
  nativeLanguage: 'ru',
  renderLink: (id, text) => <a href={`/words/${id}`}>{text}</a>,
};

const withEntry = [{ ...haus, entry }, makeWord({ id: '2', text: 'Heim' })];
const dictionary = () => screen.getByRole('region', { name: 'Dictionary' });

describe('related terms', () => {
  it('links saved terms and offers the others, but not collocations', async () => {
    renderDetails(withEntry, relations);

    expect(await screen.findByRole('link', { name: 'Heim' })).toHaveAttribute('href', '/words/2');
    for (const term of ['Zelt', 'Gebäude', 'Häuser']) {
      expect(screen.getByRole('button', { name: `Add “${term}”` })).toBeVisible();
    }
    expect(within(dictionary()).getByText('zu Hause sein')).toBeVisible();
    expect(screen.queryByRole('button', { name: /zu Hause/ })).not.toBeInTheDocument();
  });

  it('adds the dictionary form once, links it, and undoes', async () => {
    const { repository } = renderDetails(withEntry, relations);
    const found = makeEntry({ headword: 'Häuser', lemma: 'Haustier' });
    vi.spyOn(repository, 'lookupEntry').mockResolvedValue(found);
    const create = vi.spyOn(repository, 'create');

    await userEvent.dblClick(await screen.findByRole('button', { name: 'Add “Häuser”' }));

    const link = await screen.findByRole('link', { name: 'Häuser' });
    await waitFor(() => expect(link).toHaveFocus());
    expect(create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        text: 'Haustier',
        language: 'de',
        translation: '«Haustier» [de→ru]',
        entry: found,
      }),
    );
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));

    expect(await screen.findByRole('button', { name: 'Add “Häuser”' })).toBeVisible();
    await expect(repository.match('de', ['Haustier'])).resolves.toEqual(new Map());
  });

  it('saves without an entry when only the lookup fails', async () => {
    const { repository } = renderDetails(withEntry, relations);
    vi.spyOn(repository, 'lookupEntry').mockRejectedValue(new Error('down'));
    const create = vi.spyOn(repository, 'create');

    await press('Add “Zelt”');

    expect(await screen.findByRole('link', { name: 'Zelt' })).toBeVisible();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ entry: null }));
  });

  it('saves nothing when the translation fails', async () => {
    const { repository } = renderDetails(withEntry, relations);
    vi.spyOn(repository, 'suggestTranslation').mockRejectedValue(new Error('down'));
    const create = vi.spyOn(repository, 'create');

    await press('Add “Zelt”');

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not add “Zelt”');
    expect(create).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Add “Zelt”' })).not.toHaveAttribute('aria-disabled');
  });

  it('links a word that turns out to be saved already, and reports a failed undo', async () => {
    const { repository } = renderDetails(withEntry, relations);
    vi.spyOn(repository, 'lookupEntry').mockResolvedValueOnce(
      makeEntry({ headword: 'Häuser', lemma: 'Haus' }),
    );

    await press('Add “Häuser”');
    expect(await screen.findByRole('link', { name: 'Häuser' })).toHaveAttribute('href', '/words/1');
    expect(screen.getByRole('dialog', { name: '“Haus” is already in your words' })).toBeVisible();

    vi.spyOn(repository, 'remove').mockRejectedValueOnce(new Error('down'));
    await press('Add “Zelt”');
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));
    expect(await screen.findByText('Could not undo')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Zelt' })).toBeVisible();
  });
});
