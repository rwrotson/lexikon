import type { Preferences, User } from './user';

/**
 * Port for the web session. `current()` resolves to `null` without a valid session and throws
 * `AccessDeniedError` for an account without access. `startLogIn()` leaves the app for the log-in
 * page, which returns to the path `returnTo`.
 */
export interface SessionRepository {
  current(): Promise<User | null>;
  startLogIn(returnTo: string): void;
  updatePreferences(changes: Partial<Preferences>): Promise<User>;
  logOut(): Promise<void>;
}
