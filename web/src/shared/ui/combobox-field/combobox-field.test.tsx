import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { ComboboxField, type ComboboxOption } from './combobox-field';

const options: readonly ComboboxOption[] = [
  { value: 'a', label: 'Apple', hint: 'fruit' },
  { value: 'b', label: 'Banana' },
];

function Field({
  onChange,
  initial = 'a',
}: {
  readonly onChange: (value: string) => void;
  readonly initial?: string;
}): ReactNode {
  const [value, setValue] = useState(initial);
  return (
    <ComboboxField
      label="Food"
      name="food"
      value={value}
      options={options}
      search={(query) =>
        options.filter((option) => option.label.toLowerCase().startsWith(query.toLowerCase()))
      }
      resolve={(text) => text.trim()}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

const input = () => screen.getByRole('combobox', { name: 'Food' });

describe('ComboboxField', () => {
  it('shows the label of the value and all options until something is typed', async () => {
    render(<Field onChange={vi.fn()} />);

    expect(input()).toHaveValue('Apple');
    await userEvent.click(input());

    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('chooses a suggestion with the keyboard', async () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);

    await userEvent.click(input());
    await userEvent.keyboard('ban');
    expect(onChange).not.toHaveBeenCalled();
    await userEvent.keyboard('{Enter}');

    expect(onChange).toHaveBeenCalledExactlyOnceWith('b');
    expect(input()).toHaveValue('Banana');
  });

  it('chooses a suggestion with the pointer', async () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);

    await userEvent.click(input());
    await userEvent.click(screen.getByRole('option', { name: 'Banana' }));

    expect(onChange).toHaveBeenCalledExactlyOnceWith('b');
  });

  it('confirms other text with Enter or by leaving', async () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);

    await userEvent.clear(input());
    await userEvent.type(input(), 'kiwi{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('kiwi');

    await userEvent.clear(input());
    await userEvent.type(input(), 'fig');
    await userEvent.tab();
    expect(onChange).toHaveBeenLastCalledWith('fig');
  });

  it('drops typed text on Escape', async () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);

    await userEvent.click(input());
    await userEvent.keyboard('ban{Escape}');
    await userEvent.tab();

    expect(onChange).not.toHaveBeenCalled();
    expect(input()).toHaveValue('Apple');
  });

  it('keeps an unchanged value quiet and shows an empty one as blank', async () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} initial="" />);

    expect(input()).toHaveValue('');
    await userEvent.click(input());
    await userEvent.tab();

    expect(onChange).not.toHaveBeenCalled();
  });
});
