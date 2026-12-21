import {
  type ApiClient,
  authLogin,
  authLogout,
  authMe,
  authUpdatePreferences,
  isApiError,
  type UserResponse,
} from '@/shared/api';

import type { SessionRepository } from '../model/repository';
import { InvalidCredentialsError, type User } from '../model/user';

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

/** Session repository backed by `/api/v1/auth`; the browser keeps the session cookie. */
export function createHttpSessionRepository(client: ApiClient): SessionRepository {
  return {
    current: async () => {
      try {
        const { data } = await authMe({ client, throwOnError: true });
        return toUser(data);
      } catch (error) {
        if (isApiError(error, 401)) {
          return null;
        }
        throw error;
      }
    },
    logIn: async (email, password) => {
      try {
        const { data } = await authLogin({ client, body: { email, password }, throwOnError: true });
        return toUser(data);
      } catch (error) {
        throw isApiError(error, 401) ? new InvalidCredentialsError() : error;
      }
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
      await authLogout({ client, throwOnError: true });
    },
  };
}
