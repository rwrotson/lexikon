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

/** Raised when the email or password is wrong. */
export class InvalidCredentialsError extends Error {
  override readonly name = 'InvalidCredentialsError';

  constructor() {
    super('Wrong email or password');
  }
}
