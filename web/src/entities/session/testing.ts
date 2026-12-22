import { describe, expect, it } from 'vitest';

import type { SessionRepository } from './model/repository';
import type { User } from './model/user';

/** User of the fake and of the mock API. */
export const demoUser: User = {
  id: '6f1c2a4e-0000-4000-8000-000000000001',
  email: 'demo@example.com',
  nativeLanguage: 'ru',
  preferences: {
    showDictionarySources: true,
    theme: 'system',
    defaultWordLanguage: null,
    showReviewContextBeforeAnswer: true,
  },
};

/** In-memory `SessionRepository` for tests; `signedIn` sets the initial state. */
export function createFakeSessionRepository({
  signedIn = true,
  startLogIn = (): void => undefined,
}: {
  readonly signedIn?: boolean;
  readonly startLogIn?: SessionRepository['startLogIn'];
} = {}): SessionRepository {
  let user: User | null = signedIn ? demoUser : null;
  return {
    current: () => Promise.resolve(user),
    startLogIn,
    updatePreferences: (changes) => {
      if (user === null) {
        return Promise.reject(new Error('Session expired'));
      }
      user = { ...user, preferences: { ...user.preferences, ...changes } };
      return Promise.resolve(user);
    },
    logOut: () => {
      user = null;
      return Promise.resolve();
    },
  };
}

/** Behaviour every `SessionRepository` adapter must share; `create` returns a signed-in one. */
export function describeSessionRepositoryContract(
  name: string,
  create: () => SessionRepository,
): void {
  describe(`${name} satisfies the SessionRepository contract`, () => {
    it('keeps the user between reads', async () => {
      const repository = create();

      await expect(repository.current()).resolves.toEqual(demoUser);
      await expect(repository.current()).resolves.toEqual(demoUser);
    });

    it('updates individual preferences and needs a session for it', async () => {
      const repository = create();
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
      await expect(repository.current()).resolves.toMatchObject({ preferences });

      await repository.logOut();
      await expect(repository.updatePreferences({ theme: 'light' })).rejects.toThrow();
    });

    it('ends the session on log-out', async () => {
      const repository = create();

      await repository.logOut();

      await expect(repository.current()).resolves.toBeNull();
    });
  });
}
