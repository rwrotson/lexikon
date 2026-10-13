import { test as base, expect } from '@playwright/test';

const SESSION_PROBE = '/api/v1/auth/me';

/** Playwright `test` that fails on browser console errors and uncaught exceptions (CSP violations included). */
export const test = base.extend<{
  /** Browser errors a test expects; any other error fails it. */
  allowedBrowserErrors: readonly RegExp[];
  failOnBrowserErrors: undefined;
}>({
  allowedBrowserErrors: [[], { option: true }],
  failOnBrowserErrors: [
    async ({ page, allowedBrowserErrors }, use) => {
      const errors: string[] = [];
      const record = (text: string): void => {
        if (!allowedBrowserErrors.some((pattern) => pattern.test(text))) {
          errors.push(text);
        }
      };
      page.on('console', (message) => {
        // Signed out, `/auth/me` answers 401; Chrome logs every failed response as an error.
        const sessionProbe =
          message.location().url.endsWith(SESSION_PROBE) && message.text().includes('401');
        if (message.type() === 'error' && !sessionProbe) {
          record(message.text());
        }
      });
      page.on('pageerror', (error) => {
        record(error.message);
      });
      await use(undefined);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
