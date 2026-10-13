import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { createQueryWrapper } from '@/shared/testing';
import { ToastProvider } from '@/shared/ui';

import { DeleteWordButton } from './delete-word-button';

const word = makeWord({ id: '1', text: 'Haus' });

function renderButton(repository: WordRepository) {
  const onDeleted = vi.fn();
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <ToastProvider>
          <DeleteWordButton word={word} onDeleted={onDeleted} />
        </ToastProvider>
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
  return { onDeleted };
}

async function confirmDelete(): Promise<void> {
  await userEvent.click(screen.getByRole('button', { name: 'Delete word' }));
  expect(await screen.findByRole('alertdialog', { name: 'Delete “Haus”?' })).toBeVisible();
  await userEvent.click(screen.getByRole('button', { name: 'Delete' }));
}

describe('DeleteWordButton', () => {
  it('deletes the word after confirmation', async () => {
    const repository = createFakeWordRepository([word]);
    const { onDeleted } = renderButton(repository);

    await confirmDelete();

    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledOnce();
    });
    await expect(repository.list({})).resolves.toMatchObject({ words: [] });
  });

  it('treats a word that is already gone as deleted', async () => {
    const { onDeleted } = renderButton(createFakeWordRepository());

    await confirmDelete();

    await waitFor(() => {
      expect(onDeleted).toHaveBeenCalledOnce();
    });
  });

  it('reports a failed deletion', async () => {
    const repository = createFakeWordRepository([word]);
    vi.spyOn(repository, 'remove').mockRejectedValue(new Error('offline'));
    const { onDeleted } = renderButton(repository);

    await confirmDelete();

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not delete the word');
    expect(onDeleted).not.toHaveBeenCalled();
  });
});
