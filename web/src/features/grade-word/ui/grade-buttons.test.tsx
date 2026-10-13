import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type WordRepository, WordRepositoryProvider } from '@/entities/word';
import { createFakeWordRepository, makeWord } from '@/entities/word/testing';
import { createQueryWrapper } from '@/shared/testing';
import { ToastProvider } from '@/shared/ui';

import { GradeButtons } from './grade-buttons';

const word = makeWord({ id: '1', text: 'Haus' });

function renderButtons(repository: WordRepository) {
  const onGraded = vi.fn();
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <WordRepositoryProvider value={repository}>
        <ToastProvider>
          <GradeButtons word={word} onGraded={onGraded} />
          <input aria-label="Notes" />
        </ToastProvider>
      </WordRepositoryProvider>
    </QueryWrapper>,
  );
  return { onGraded };
}

describe('GradeButtons', () => {
  it('records the clicked grade and reports the rescheduled word', async () => {
    const repository = createFakeWordRepository([word]);
    const { onGraded } = renderButtons(repository);

    await userEvent.click(screen.getByRole('button', { name: /^Good/ }));

    await waitFor(() => {
      expect(onGraded).toHaveBeenCalledWith(
        expect.objectContaining({ id: '1', status: 'learning' }),
      );
    });
    await expect(repository.history('1')).resolves.toMatchObject([{ score: 4 }]);
  });

  it('describes each button and its shortcut', () => {
    renderButtons(createFakeWordRepository([word]));

    const again = screen.getByRole('button', { name: /^Again/ });
    expect(again).toHaveAttribute('aria-keyshortcuts', '1');
    expect(again).toHaveAccessibleDescription('Forgot it');
  });

  it('grades with keys 1 to 4 outside text fields', async () => {
    const repository = createFakeWordRepository([word]);
    const { onGraded } = renderButtons(repository);

    await userEvent.click(screen.getByRole('textbox', { name: 'Notes' }));
    await userEvent.keyboard('4');
    expect(onGraded).not.toHaveBeenCalled();

    await userEvent.click(document.body);
    await userEvent.keyboard('9');
    await userEvent.keyboard('{Control>}1{/Control}');
    await userEvent.keyboard('1');

    await waitFor(() => {
      expect(onGraded).toHaveBeenCalledOnce();
    });
    await expect(repository.history('1')).resolves.toMatchObject([{ score: 1 }]);
  });

  it('reports a failed answer', async () => {
    const repository = createFakeWordRepository([word]);
    vi.spyOn(repository, 'review').mockRejectedValue(new Error('offline'));
    const { onGraded } = renderButtons(repository);

    await userEvent.click(screen.getByRole('button', { name: /^Easy/ }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save the answer');
    expect(onGraded).not.toHaveBeenCalled();
  });
});
