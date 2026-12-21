import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  type SessionRepository,
  SessionRepositoryProvider,
  useCurrentUser,
} from '@/entities/session';
import { createFakeSessionRepository, demoUser } from '@/entities/session/testing';
import { createQueryWrapper } from '@/shared/testing';
import { ToastProvider } from '@/shared/ui';

import { ProfileMenu } from './profile-menu';

function Current(): ReactNode {
  const user = useCurrentUser();
  return user ? (
    <>
      <ProfileMenu user={user} settingsLink={<a href="/settings">Settings</a>} />
      <output>{user.preferences.theme}</output>
    </>
  ) : (
    <p>Signed out</p>
  );
}

async function openMenu(repository: SessionRepository) {
  const QueryWrapper = createQueryWrapper();
  render(
    <QueryWrapper>
      <SessionRepositoryProvider value={repository}>
        <ToastProvider>
          <Current />
        </ToastProvider>
      </SessionRepositoryProvider>
    </QueryWrapper>,
  );
  await userEvent.click(await screen.findByRole('button', { name: 'Account menu' }));
}

const theme = (name: string) => screen.getByRole('menuitemradio', { name: new RegExp(name) });

describe('ProfileMenu', () => {
  it('shows the account and saves the chosen theme to it', async () => {
    const repository = createFakeSessionRepository();
    await openMenu(repository);

    expect(screen.getByRole('menu')).toHaveTextContent(demoUser.email);
    await userEvent.click(theme('Dark'));

    expect(screen.getByRole('status')).toHaveTextContent('dark');
    await waitFor(async () => {
      expect((await repository.current())?.preferences.theme).toBe('dark');
    });
  });

  it('runs rapid changes in order and returns to the stored theme after a failure', async () => {
    const repository = createFakeSessionRepository();
    const first = Promise.withResolvers<typeof demoUser>();
    const second = Promise.withResolvers<typeof demoUser>();
    const update = vi
      .spyOn(repository, 'updatePreferences')
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);
    await openMenu(repository);

    await userEvent.click(theme('Dark'));
    await userEvent.click(theme('Light'));
    expect(screen.getByRole('status', { hidden: true })).toHaveTextContent('light');
    expect(update).toHaveBeenCalledOnce();

    first.resolve({ ...demoUser, preferences: { ...demoUser.preferences, theme: 'dark' } });
    await waitFor(() => {
      expect(update).toHaveBeenCalledTimes(2);
    });
    expect(theme('Light')).toBeChecked();
    second.reject(new Error('offline'));

    await waitFor(() => {
      expect(theme('Dark')).toBeChecked();
    });
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not save settings');
  });

  it('logs out', async () => {
    const repository = createFakeSessionRepository();
    await openMenu(repository);

    await userEvent.click(screen.getByRole('menuitem', { name: 'Log out' }));

    expect(await screen.findByText('Signed out')).toBeVisible();
  });
});
