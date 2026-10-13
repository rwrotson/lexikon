import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { TextField } from './text-field';

describe('TextField', () => {
  it('labels the control and reports changes', async () => {
    const onChange = vi.fn();
    render(
      <TextField label="Word" name="text" value="" onChange={onChange} description="As written" />,
    );

    const control = screen.getByRole('textbox', { name: 'Word' });
    await userEvent.type(control, 'a');

    expect(onChange).toHaveBeenCalledWith('a');
    expect(control).toHaveAccessibleDescription('As written');
  });

  it('marks the control invalid and shows the error', () => {
    render(<TextField label="Word" name="text" value="" onChange={vi.fn()} error="Required" />);

    expect(screen.getByRole('textbox', { name: 'Word' })).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Required')).toBeVisible();
  });

  it('renders other input types', () => {
    render(
      <TextField label="Password" name="password" type="password" value="" onChange={vi.fn()} />,
    );

    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'password');
  });
});
