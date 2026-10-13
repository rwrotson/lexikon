import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { SelectField } from './select-field';

describe('SelectField', () => {
  it('labels the select and reports the chosen value', async () => {
    const onChange = vi.fn();
    render(
      <SelectField
        label="Status"
        name="status"
        value=""
        options={[
          { value: '', label: 'Any' },
          { value: 'new', label: 'New' },
        ]}
        onChange={onChange}
      />,
    );

    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Status' }), 'New');

    expect(onChange).toHaveBeenCalledWith('new');
  });
});
