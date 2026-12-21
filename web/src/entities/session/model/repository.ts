import type { Preferences, User } from './user';

/**
 * Port for the web session. `current()` resolves to `null` without a valid session; `logIn()`
 * throws `InvalidCredentialsError` for a wrong email or password.
 */
export interface SessionRepository {
  current(): Promise<User | null>;
  logIn(email: string, password: string): Promise<User>;
  updatePreferences(changes: Partial<Preferences>): Promise<User>;
  logOut(): Promise<void>;
}
