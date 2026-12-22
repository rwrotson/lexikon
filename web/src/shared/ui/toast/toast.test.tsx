import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { ToastProvider, type ToastOptions, useToast } from './toast';

function ShowButton(options: ToastOptions) {
  const toast = useToast();
  return (
    <button
      type="button"
      onClick={() => {
        toast.show(options);
      }}
    >
      Show
    </button>
  );
}

function renderToast(options: ToastOptions, timeout?: number): void {
  render(
    <ToastProvider {...(timeout === undefined ? {} : { timeout })}>
      <ShowButton {...options} />
    </ToastProvider>,
  );
}

describe('ToastProvider', () => {
  it('shows an error toast that interrupts assistive technology', async () => {
    renderToast({ title: 'Could not delete', description: 'Try again', type: 'error' });

    await userEvent.click(screen.getByRole('button', { name: 'Show' }));

    // High-priority toasts are announced through a live alert; the visual toast is hidden from it.
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not deleteTry again');
    const toast = screen.getByRole('alertdialog', { hidden: true });
    expect(toast).toHaveTextContent('Could not deleteTry again');
    expect(toast).toHaveAttribute('data-type', 'error');
  });

  it('shows a success toast and dismisses it', async () => {
    renderToast({ title: 'Saved', type: 'success' });

    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    // The close button is exposed once the stack expands on hover or focus.
    await userEvent.hover(await screen.findByRole('dialog', { name: 'Saved' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Dismiss notification' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Saved' })).not.toBeInTheDocument();
    });
  });

  it('closes a toast after the timeout', async () => {
    renderToast({ title: 'Saved', type: 'success' }, 50);

    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(await screen.findByRole('dialog', { name: 'Saved' })).toBeVisible();

    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Saved' })).not.toBeInTheDocument();
    });
  });

  it('runs the action of a toast and closes it', async () => {
    const onClick = vi.fn();
    renderToast({ title: 'Added', type: 'success', action: { label: 'Undo', onClick } });

    await userEvent.click(screen.getByRole('button', { name: 'Show' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Undo' }));

    expect(onClick).toHaveBeenCalledOnce();
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'Added' })).not.toBeInTheDocument();
    });
  });
});
