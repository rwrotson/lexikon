import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { type SessionRepository, sessionKeys, SessionRepositoryProvider } from '@/entities/session';
import {
  createFakeSessionRepository,
  DEMO_CREDENTIALS,
  demoUser,
} from '@/entities/session/testing';
import { NetworkError } from '@/shared/api';
import { createQueryWrapper, createTestQueryClient } from '@/shared/testing';

import { LogInForm } from './log-in-form';

function renderForm(
  repository: SessionRepository = createFakeSessionRepository({ signedIn: false }),
) {
  const queryClient = createTestQueryClient();
  const onLoggedIn = vi.fn();
  const QueryWrapper = createQueryWrapper(queryClient);
  render(
    <QueryWrapper>
      <SessionRepositoryProvider value={repository}>
        <LogInForm onLoggedIn={onLoggedIn} />
      </SessionRepositoryProvider>
    </QueryWrapper>,
  );
  return { queryClient, onLoggedIn };
}

async function submit(email: string, password: string): Promise<void> {
  if (email !== '') {
    await userEvent.type(screen.getByRole('textbox', { name: 'Email' }), email);
  }
  if (password !== '') {
    await userEvent.type(screen.getByLabelText('Password'), password);
  }
  await userEvent.click(screen.getByRole('button', { name: 'Log in' }));
}

describe('LogInForm', () => {
  it('logs in, stores the session, and reports the user', async () => {
    const { queryClient, onLoggedIn } = renderForm();

    await submit(` ${DEMO_CREDENTIALS.email} `, DEMO_CREDENTIALS.password);

    await waitFor(() => {
      expect(onLoggedIn).toHaveBeenCalledWith(demoUser);
    });
    expect(queryClient.getQueryData(sessionKeys.current())).toEqual(demoUser);
  });

  it('requires both fields', async () => {
    renderForm();

    await submit('', '');

    expect(await screen.findByText('Enter your email')).toBeVisible();
    expect(screen.getByText('Enter your password')).toBeVisible();
  });

  it('reports wrong credentials', async () => {
    const { onLoggedIn } = renderForm();

    await submit(DEMO_CREDENTIALS.email, 'wrong');

    expect(await screen.findByRole('alert')).toHaveTextContent('Wrong email or password');
    expect(onLoggedIn).not.toHaveBeenCalled();
  });

  it('reports other failures', async () => {
    const repository = createFakeSessionRepository({ signedIn: false });
    vi.spyOn(repository, 'logIn').mockRejectedValue(new NetworkError(new TypeError('offline')));
    renderForm(repository);

    await submit(DEMO_CREDENTIALS.email, DEMO_CREDENTIALS.password);

    expect(await screen.findByRole('alert')).toHaveTextContent('Could not reach the server');
  });
});
