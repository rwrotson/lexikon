import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { isInteractive, isTextEntry, useShortcuts } from './shortcuts';

function Page({ onKey }: { readonly onKey: (key: string) => void }): ReactNode {
  useShortcuts((event) => {
    onKey(event.key);
  });
  return (
    <>
      <input aria-label="Notes" />
      <button type="button">Save</button>
    </>
  );
}

describe('useShortcuts', () => {
  it('ignores repeats and modifier chords and stops with the component', async () => {
    const onKey = vi.fn();
    const { unmount } = render(<Page onKey={onKey} />);

    await userEvent.keyboard('a{Control>}b{/Control}');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', repeat: true }));
    unmount();
    await userEvent.keyboard('d');

    expect(onKey.mock.calls.flat()).toEqual(['a']);
  });

  it('tells text fields and controls from the rest of the page', () => {
    render(<Page onKey={vi.fn()} />);
    const input = screen.getByRole('textbox');
    const button = screen.getByRole('button');

    expect([input, button, document.body, null].map(isTextEntry)).toEqual([
      true,
      false,
      false,
      false,
    ]);
    expect([input, button, document.body, null].map(isInteractive)).toEqual([
      true,
      true,
      false,
      false,
    ]);
  });
});
