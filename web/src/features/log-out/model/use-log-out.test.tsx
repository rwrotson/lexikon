import type { QueryClient } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type SessionRepository, sessionKeys, SessionRepositoryProvider } from '@/entities/session';
import { createFakeSessionRepository, demoUser } from '@/entities/session/testing';
import { createQueryWrapper, createTestQueryClient } from '@/shared/testing';
import { ToastProvider } from '@/shared/ui';

import { useLogOut } from './use-log-out';

function LogOut() {
  const { logOut } = useLogOut();
  return <button onClick={logOut}>Log out</button>;
}

function renderButton(repository: SessionRepository): { queryClient: QueryClient } {
  const queryClient = createTestQueryClient();
  queryClient.setQueryData(sessionKeys.current(), demoUser);
  queryClient.setQueryData(['words', 'list', {}], { pages: [] });
  const QueryWrapper = createQueryWrapper(queryClient);
  render(
    <QueryWrapper>
      <SessionRepositoryProvider value={repository}>
        <ToastProvider>
          <LogOut />
        </ToastProvider>
      </SessionRepositoryProvider>
    </QueryWrapper>,
  );
  return { queryClient };
}

describe('useLogOut', () => {
  it('ends the session and clears cached data', async () => {
    const repository = createFakeSessionRepository();
    const { queryClient } = renderButton(repository);

    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));

    await waitFor(() => {
      expect(queryClient.getQueryData(sessionKeys.current())).toBeNull();
    });
    expect(queryClient.getQueryData(['words', 'list', {}])).toBeUndefined();
    await expect(repository.current()).resolves.toBeNull();
  });

  it('reports a failure and keeps the session', async () => {
    const repository = createFakeSessionRepository();
    vi.spyOn(repository, 'logOut').mockRejectedValue(new Error('offline'));
    const { queryClient } = renderButton(repository);

    await userEvent.click(screen.getByRole('button', { name: 'Log out' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not log out');
    expect(queryClient.getQueryData(sessionKeys.current())).toEqual(demoUser);
  });
});
