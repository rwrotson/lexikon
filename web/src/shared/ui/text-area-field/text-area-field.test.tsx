import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TextAreaField } from './text-area-field';

describe('TextAreaField', () => {
  it('labels the control and reports changes', async () => {
    const onChange = vi.fn();
    render(
      <TextAreaField
        label="Note"
        name="content"
        value=""
        onChange={onChange}
        description="Up to 500 characters"
      />,
    );

    const control = screen.getByRole('textbox', { name: 'Note' });
    await userEvent.type(control, 'a');

    expect(onChange).toHaveBeenCalledWith('a');
    expect(control).toHaveAccessibleDescription('Up to 500 characters');
  });

  it('marks the control invalid and shows the error', () => {
    render(
      <TextAreaField label="Note" name="content" value="" onChange={vi.fn()} error="Required" />,
    );

    expect(screen.getByRole('textbox', { name: 'Note' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Required')).toBeVisible();
  });
});
