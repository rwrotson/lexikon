import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type Word, type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { createQueryWrapper } from '@/shared/testing';

import { EditWordForm } from './edit-word-form';

const word = makeWord({
  id: '1',
  text: 'Hause',
  translation: 'дом',
  context: 'Zu Hause',
  sourceUrl: 'https://example.com',
});

function renderForm(repository: WordRepository, target: Word = word) {
  const onSaved = vi.fn();
  const onCancel = vi.fn();
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <EditWordForm word={target} onSaved={onSaved} onCancel={onCancel} />
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
  return { onSaved, onCancel };
}

const field = (name: string) => screen.getByRole('textbox', { name });

describe('EditWordForm', () => {
  it('starts with the current values and saves changes, clearing blank fields', async () => {
    const repository = createFakeWordRepository([word]);
    const { onSaved } = renderForm(repository);

    expect(field('Context')).toHaveValue('Zu Hause');
    await userEvent.clear(field('Word'));
    await userEvent.type(field('Word'), 'Haus');
    await userEvent.clear(field('Context'));
    await userEvent.clear(field('Source link'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(onSaved).toHaveBeenCalledWith(
        expect.objectContaining({ text: 'Haus', context: null, sourceUrl: null }),
      );
    });
    await expect(repository.get('1')).resolves.toMatchObject({ text: 'Haus', context: null });
  });

  it('saves notes, tags, and own examples', async () => {
    const repository = createFakeWordRepository([word]);
    renderForm(repository);

    await userEvent.type(field('Notes'), 'Mnemonic');
    await userEvent.type(field('Tags'), '#home, zeit.de, home,');
    await userEvent.type(field('Your examples'), 'Eins{Enter}{Enter}Zwei ');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(async () => {
      await expect(repository.get('1')).resolves.toMatchObject({
        notes: 'Mnemonic',
        tags: ['home', 'zeit.de'],
        ownExamples: ['Eins', 'Zwei'],
      });
    });
  });

  it('starts empty optional fields blank', () => {
    renderForm(createFakeWordRepository(), makeWord({ id: '2' }));

    expect(field('Context')).toHaveValue('');
    expect(field('Source link')).toHaveValue('');
    expect(field('Notes')).toHaveValue('');
    expect(field('Tags')).toHaveValue('');
  });

  it('validates required fields', async () => {
    renderForm(createFakeWordRepository([word]));

    await userEvent.clear(field('Translation'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByText('Enter a translation')).toBeVisible();
  });

  it('reports a duplicate text', async () => {
    renderForm(createFakeWordRepository([word, makeWord({ id: '2', text: 'Baum' })]));

    await userEvent.clear(field('Word'));
    await userEvent.type(field('Word'), 'baum');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('“baum” is already in your words');
  });

  it('reports other failures and cancels', async () => {
    const repository = createFakeWordRepository([word]);
    vi.spyOn(repository, 'update').mockRejectedValue(new Error('boom'));
    const { onCancel } = renderForm(repository);

    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Something unexpected happened');
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(onCancel).toHaveBeenCalledOnce();
  });
});
