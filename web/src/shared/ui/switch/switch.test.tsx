import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { Switch } from './switch';

describe('Switch', () => {
  it('toggles from its label and from the keyboard', async () => {
    const onChange = vi.fn();
    render(<Switch label="Sound" checked={false} onChange={onChange} />);
    const control = screen.getByRole('switch', { name: 'Sound' });

    await userEvent.click(screen.getByText('Sound'));
    control.focus();
    await userEvent.keyboard(' ');

    expect(onChange.mock.calls).toEqual([[true], [true]]);
  });
});
