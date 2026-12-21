import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ReactNode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { LanguageField } from './language-field';

function Field({
  onChange,
  initial = '',
}: {
  readonly onChange: (code: string) => void;
  readonly initial?: string;
}): ReactNode {
  const [value, setValue] = useState(initial);
  return (
    <LanguageField
      label="Language"
      name="language"
      value={value}
      ownLanguages={['fr']}
      emptyLabel="Last used language"
      onChange={(code) => {
        setValue(code);
        onChange(code);
      }}
    />
  );
}

const input = () => screen.getByRole('combobox', { name: 'Language' });

describe('LanguageField', () => {
  it('offers clearing, then own languages, and finds others by name', async () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} initial="de" />);

    expect(input()).toHaveValue('German');
    await userEvent.click(input());
    const [first, second] = screen.getAllByRole('option');
    expect(first).toHaveTextContent('Last used language');
    expect(second).toHaveTextContent('French');

    await userEvent.keyboard('span{Enter}');
    expect(onChange).toHaveBeenLastCalledWith('es');
    expect(input()).toHaveValue('Spanish');

    await userEvent.click(input());
    await userEvent.click(screen.getByRole('option', { name: 'Last used language' }));
    expect(onChange).toHaveBeenLastCalledWith('');
    expect(input()).toHaveValue('');
  });

  it('accepts a code outside the list', async () => {
    const onChange = vi.fn();
    render(<Field onChange={onChange} />);

    await userEvent.type(input(), 'pt-BR');
    await userEvent.click(screen.getByRole('option', { name: 'Use code “pt-BR”' }));

    expect(onChange).toHaveBeenLastCalledWith('pt-BR');
    expect(input()).toHaveValue('Brazilian Portuguese');
  });
});
