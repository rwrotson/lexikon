import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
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
      <WordRepositoryProvider value={repository}>
        <CreateWordForm onCreated={onCreated} />
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
  return { repository, onCreated };
}

const field = (name: string) => screen.getByRole('textbox', { name });
const submit = () => userEvent.click(screen.getByRole('button', { name: 'Add word' }));

async function fillRequired(text: string, language: string, translation: string) {
  await userEvent.type(field('Word'), text);
  await userEvent.clear(field('Language'));
  await userEvent.type(field('Language'), language);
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
    expect(field('Language')).toHaveValue('de');
    expect(useLastLanguageStore.getState().language).toBe('de');
  });

  it('starts with the last language', () => {
    useLastLanguageStore.setState({ language: 'fr' });
    renderForm();

    expect(field('Language')).toHaveValue('fr');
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

    await userEvent.type(field('Language'), 'German');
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
