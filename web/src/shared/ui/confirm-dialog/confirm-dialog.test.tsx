import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ConfirmDialog } from './confirm-dialog';

function renderDialog(onConfirm: () => Promise<unknown>): void {
  render(
    <ConfirmDialog
      trigger="Delete"
      triggerLabel="Delete note"
      title="Delete note?"
      description="This cannot be undone."
      confirmLabel="Delete"
      onConfirm={onConfirm}
    />,
  );
}

describe('ConfirmDialog', () => {
  it('names the trigger by its content without a label', () => {
    render(
      <ConfirmDialog
        trigger="Remove"
        title="Remove?"
        description="Sure?"
        confirmLabel="Remove"
        onConfirm={() => Promise.resolve()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Remove' })).toBeInTheDocument();
  });

  it('describes the trigger', () => {
    render(
      <ConfirmDialog
        trigger="Remove"
        triggerDescription="Buy milk"
        title="Remove?"
        description="Sure?"
        confirmLabel="Remove"
        onConfirm={() => Promise.resolve()}
      />,
    );

    expect(screen.getByRole('button', { name: 'Remove' })).toHaveAccessibleDescription('Buy milk');
  });

  it('confirms the action and closes', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    renderDialog(onConfirm);

    await userEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete note?' });
    expect(dialog).toHaveAccessibleDescription('This cannot be undone.');
    await userEvent.click(screen.getByRole('button', { name: 'Delete' }));

    expect(onConfirm).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });

  it('closes when the action fails', async () => {
    renderDialog(() => Promise.reject(new Error('offline')));

    await userEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });

  it('closes without confirming on cancel', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    renderDialog(onConfirm);

    await userEvent.click(screen.getByRole('button', { name: 'Delete note' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel' }));

    expect(onConfirm).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    });
  });
});
