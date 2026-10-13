import {
  type ApiClient,
  authLogin,
  authLogout,
  authMe,
  isApiError,
  type UserResponse,
} from '@/shared/api';

import type { SessionRepository } from '../model/repository';
import { InvalidCredentialsError, type User } from '../model/user';

const toUser = (user: UserResponse): User => ({
  id: user.id,
  email: user.email,
  nativeLanguage: user.native_language,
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
    logOut: async () => {
      await authLogout({ client, throwOnError: true });
    },
  };
}
