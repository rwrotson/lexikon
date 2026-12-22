import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { GradeButtons } from './grade-buttons';

const intervals = { again: 1, hard: 6, good: 15, easy: 61 };

function renderButtons(props: Partial<ComponentProps<typeof GradeButtons>> = {}) {
  const onGrade = vi.fn();
  render(
    <StrictMode>
      <GradeButtons suggested="hard" intervals={intervals} onGrade={onGrade} {...props} />
      <input aria-label="Notes" />
    </StrictMode>,
  );
  return { onGrade };
}

describe('GradeButtons', () => {
  it('describes each grade with its interval and shortcut', () => {
    renderButtons();

    const names = screen.getAllByRole('button').map((button) => button.textContent);
    expect(names).toEqual(['Again 1 1 day', 'Hard 2 6 days', 'Good 3 15 days', 'Easy 4 2 months']);
    const hard = screen.getByRole('button', { name: /^Hard/ });
    expect(hard).toHaveAttribute('aria-keyshortcuts', '2 Enter');
    expect(hard).toHaveAccessibleDescription('Recalled with effort, suggested for this answer');
  });

  it('shows no intervals for practice', () => {
    renderButtons({ intervals: null });

    expect(screen.getByRole('button', { name: /^Again/ })).toHaveAccessibleName('Again 1');
  });

  it('grades with the mouse, keys 1 to 4, and Enter', async () => {
    const { onGrade } = renderButtons();

    await userEvent.click(screen.getByRole('button', { name: /^Easy/ }));
    await userEvent.click(document.body);
    await userEvent.keyboard('9{Control>}1{/Control}1{Enter}');

    expect(onGrade.mock.calls.flat()).toEqual(['easy', 'again', 'hard']);
  });

  it('ignores keys in text fields', async () => {
    const { onGrade } = renderButtons();
    await userEvent.type(screen.getByRole('textbox'), '1{Enter}');
    expect(onGrade).not.toHaveBeenCalled();
  });

  it('is inactive while an answer is saved', async () => {
    const { onGrade } = renderButtons({ disabled: true });

    await userEvent.click(screen.getByRole('button', { name: /^Good/ }));
    await userEvent.keyboard('3{Enter}');

    expect(onGrade).not.toHaveBeenCalled();
  });
});
