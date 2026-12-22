/** Account settings shared between signed-in browsers. */
export interface Preferences {
  readonly showDictionarySources: boolean;
  readonly theme: 'system' | 'light' | 'dark';
  readonly defaultWordLanguage: string | null;
  readonly showReviewContextBeforeAnswer: boolean;
}

/** Color themes with their names. */
export const THEME_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
] as const satisfies readonly { value: Preferences['theme']; label: string }[];

/** The signed-in person. */
export interface User {
  readonly id: string;
  readonly email: string;
  /** Language the translations are written in. */
  readonly nativeLanguage: string;
  readonly preferences: Preferences;
}

/** Why a person who is logged in cannot use Lexikon. */
export type AccessDenial = 'access-not-granted' | 'email-not-verified' | 'email-taken';

/** Raised when the log-in succeeded but the account has no access. */
export class AccessDeniedError extends Error {
  override readonly name = 'AccessDeniedError';
  readonly reason: AccessDenial;

  constructor(reason: AccessDenial) {
    super(`Access denied: ${reason}`);
    this.reason = reason;
  }
}
