import type { Page } from '@playwright/test';

/** Logs in from the log-in page; the mocks answer the gateway's page and return to `path`. */
export async function logIn(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByRole('button', { name: 'Account menu' }).waitFor();
}

/** Waits until no view transition runs. */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'));
}
