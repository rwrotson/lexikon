import { Field } from '@base-ui/react/field';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { FieldHelp } from './field-help';

describe('FieldHelp', () => {
  it('describes the field and opens and closes help from the keyboard', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn((event: SubmitEvent) => {
      event.preventDefault();
    });
    render(
      <form
        onSubmit={(event) => {
          onSubmit(event.nativeEvent);
        }}
      >
        <Field.Root>
          <FieldHelp
            label="Tags"
            description="Separate tags with commas."
            labelClassName={undefined}
          />
          <Field.Control />
        </Field.Root>
      </form>,
    );

    const control = screen.getByRole('textbox', { name: 'Tags' });
    const trigger = screen.getByRole('button', { name: 'Help for Tags' });

    expect(control).toHaveAccessibleDescription('Separate tags with commas.');
    expect(screen.getByText('Separate tags with commas.')).not.toBeVisible();
    await user.tab();
    expect(trigger).toHaveFocus();
    await user.keyboard('{Enter}');

    const popup = await screen.findByRole('dialog', { name: 'Help for Tags' });
    expect(within(popup).getByText('Separate tags with commas.')).toBeVisible();
    expect(onSubmit).not.toHaveBeenCalled();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Help for Tags' })).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });
});
