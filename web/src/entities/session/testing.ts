import { describe, expect, it } from 'vitest';

import type { SessionRepository } from './model/repository';
import { InvalidCredentialsError, type User } from './model/user';

/** Credentials accepted by the fake and by the mock API. */
export const DEMO_CREDENTIALS = { email: 'demo@example.com', password: 'demo' } as const;

/** User returned for `DEMO_CREDENTIALS`. */
export const demoUser: User = {
  id: '6f1c2a4e-0000-4000-8000-000000000001',
  email: DEMO_CREDENTIALS.email,
  nativeLanguage: 'ru',
  preferences: {
    showDictionarySources: true,
    theme: 'system',
    defaultWordLanguage: null,
    showReviewContextBeforeAnswer: true,
  },
};

/** In-memory `SessionRepository` for tests; `signedIn` sets the initial state. */
export function createFakeSessionRepository({ signedIn = true } = {}): SessionRepository {
  let profile = demoUser;
  let user: User | null = signedIn ? profile : null;
  return {
    current: () => Promise.resolve(user),
    logIn: (email, password) => {
      if (email !== DEMO_CREDENTIALS.email || password !== DEMO_CREDENTIALS.password) {
        return Promise.reject(new InvalidCredentialsError());
      }
      user = profile;
      return Promise.resolve(user);
    },
    updatePreferences: (changes) => {
      if (user === null) {
        return Promise.reject(new Error('Session expired'));
      }
      profile = { ...user, preferences: { ...user.preferences, ...changes } };
      user = profile;
      return Promise.resolve(user);
    },
    logOut: () => {
      user = null;
      return Promise.resolve();
    },
  };
}

/** Behaviour every `SessionRepository` adapter must share; `create` returns a signed-out one. */
export function describeSessionRepositoryContract(
  name: string,
  create: () => SessionRepository,
): void {
  describe(`${name} satisfies the SessionRepository contract`, () => {
    it('has no user before logging in', async () => {
      await expect(create().current()).resolves.toBeNull();
    });

    it('logs in with valid credentials and keeps the session', async () => {
      const repository = create();

      const user = await repository.logIn(DEMO_CREDENTIALS.email, DEMO_CREDENTIALS.password);

      expect(user).toEqual(demoUser);
      await expect(repository.current()).resolves.toEqual(demoUser);
    });

    it('rejects a wrong password', async () => {
      await expect(create().logIn(DEMO_CREDENTIALS.email, 'wrong')).rejects.toThrow(
        InvalidCredentialsError,
      );
    });

    it('updates individual preferences and keeps them after logging in again', async () => {
      const repository = create();
      await repository.logIn(DEMO_CREDENTIALS.email, DEMO_CREDENTIALS.password);
      await repository.updatePreferences({
        defaultWordLanguage: 'fr',
        showDictionarySources: false,
        theme: 'dark',
        showReviewContextBeforeAnswer: false,
      });
      const { preferences } = await repository.updatePreferences({ defaultWordLanguage: null });
      expect(preferences).toEqual({
        defaultWordLanguage: null,
        showDictionarySources: false,
        theme: 'dark',
        showReviewContextBeforeAnswer: false,
      });

      await repository.logOut();
      await expect(repository.updatePreferences({ theme: 'light' })).rejects.toThrow();
      const user = await repository.logIn(DEMO_CREDENTIALS.email, DEMO_CREDENTIALS.password);
      expect(user.preferences).toEqual(preferences);
    });

    it('ends the session on log-out', async () => {
      const repository = create();
      await repository.logIn(DEMO_CREDENTIALS.email, DEMO_CREDENTIALS.password);

      await repository.logOut();

      await expect(repository.current()).resolves.toBeNull();
    });
  });
}
