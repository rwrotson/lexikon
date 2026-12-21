/** Account settings shared between signed-in browsers. */
export interface Preferences {
  readonly showDictionarySources: boolean;
  readonly theme: 'system' | 'light' | 'dark';
  readonly defaultWordLanguage: string | null;
  readonly showReviewContextBeforeAnswer: boolean;
}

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
