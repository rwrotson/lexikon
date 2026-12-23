/** Reasons the gateway gives for a failed log-in. */
export const LOGIN_ERRORS = ['denied', 'expired', 'failed', 'unavailable'] as const;

/** Explanations of a failed log-in. */
export const LOGIN_ERROR_MESSAGES: Record<(typeof LOGIN_ERRORS)[number], string> = {
  denied: 'The login was cancelled.',
  expired: 'The login page was open for too long. Log in again.',
  failed: 'The login did not work. Try again.',
  unavailable: 'Logging in is not possible right now. Try again in a few minutes.',
};
