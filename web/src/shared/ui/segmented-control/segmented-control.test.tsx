import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SegmentedControl } from './segmented-control';

describe('SegmentedControl', () => {
  it('names the group and moves the choice with the arrow keys', async () => {
    const onChange = vi.fn();
    render(
      <SegmentedControl
        label="Size"
        hideLabel
        value="s"
        options={[
          { value: 's', label: 'Small' },
          { value: 'l', label: 'Large' },
        ]}
        onChange={onChange}
      />,
    );

    expect(screen.getByRole('radiogroup', { name: 'Size' })).toBeVisible();
    expect(screen.getByRole('radio', { name: 'Small' })).toBeChecked();
    await userEvent.tab();
    await userEvent.keyboard('{ArrowRight}');

    expect(onChange).toHaveBeenCalledWith('l');
  });
});
