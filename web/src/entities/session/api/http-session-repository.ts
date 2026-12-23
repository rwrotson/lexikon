import {
  type ApiClient,
  authLogout,
  authMe,
  authUpdatePreferences,
  isApiError,
  type UserResponse,
} from '@/shared/api';

import type { SessionRepository } from '../model/repository';
import { type AccessDenial, AccessDeniedError, type User } from '../model/user';

const toUser = (user: UserResponse): User => ({
  id: user.id,
  email: user.email,
  nativeLanguage: user.native_language,
  preferences: {
    showDictionarySources: user.preferences.show_dictionary_sources,
    theme: user.preferences.theme,
    defaultWordLanguage: user.preferences.default_word_language,
    showReviewContextBeforeAnswer: user.preferences.show_review_context_before_answer,
  },
});

const ACCESS_DENIALS: ReadonlyMap<string, AccessDenial> = new Map([
  ['urn:lexikon:access-not-granted', 'access-not-granted'],
  ['urn:lexikon:email-not-verified', 'email-not-verified'],
  ['urn:lexikon:email-taken', 'email-taken'],
]);

/** Returns why the backend refused the account; `undefined` for any other failure. */
export function readAccessDenial(error: unknown): AccessDenial | undefined {
  return isApiError(error, 403) ? ACCESS_DENIALS.get(error.problem?.type ?? '') : undefined;
}

/**
 * Session repository backed by `/api/v1/auth` and the log-in gateway (uye-gate) under `/auth`; the
 * browser keeps the session cookie. `navigate` leaves the app for another page of the site.
 */
export function createHttpSessionRepository(
  client: ApiClient,
  navigate: (url: string) => void = (url) => {
    window.location.assign(url);
  },
): SessionRepository {
  return {
    current: async () => {
      try {
        const { data } = await authMe({ client, throwOnError: true });
        return toUser(data);
      } catch (error) {
        if (isApiError(error, 401)) {
          return null;
        }
        const denial = readAccessDenial(error);
        throw denial === undefined ? error : new AccessDeniedError(denial);
      }
    },
    startLogIn: (returnTo) => {
      navigate(`/auth/login?next=${encodeURIComponent(returnTo)}`);
    },
    updatePreferences: async (changes) => {
      const { showDictionarySources, theme, defaultWordLanguage, showReviewContextBeforeAnswer } =
        changes;
      const { data } = await authUpdatePreferences({
        client,
        body: {
          ...(showDictionarySources === undefined
            ? {}
            : { show_dictionary_sources: showDictionarySources }),
          ...(theme === undefined ? {} : { theme }),
          ...(defaultWordLanguage === undefined
            ? {}
            : { default_word_language: defaultWordLanguage }),
          ...(showReviewContextBeforeAnswer === undefined
            ? {}
            : { show_review_context_before_answer: showReviewContextBeforeAnswer }),
        },
        throwOnError: true,
      });
      return toUser(data);
    },
    logOut: async () => {
      // The gateway first: it answers even when the backend or Keycloak is down.
      await client.post({ url: '/auth/logout', throwOnError: true });
      // Ends a session from the time of password log-ins, which the gateway does not know.
      await authLogout({ client, throwOnError: true });
    },
  };
}
