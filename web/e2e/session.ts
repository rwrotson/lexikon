import type { Page } from '@playwright/test';

import { MOCK_CREDENTIALS } from '../src/shared/mocks/credentials.ts';

/** Logs in through the log-in page with the mock API's demo account. */
export async function logIn(page: Page, path = '/'): Promise<void> {
  await page.goto(path);
  await page.getByRole('textbox', { name: 'Email' }).fill(MOCK_CREDENTIALS.email);
  await page.getByLabel('Password').fill(MOCK_CREDENTIALS.password);
  await page.getByRole('button', { name: 'Log in' }).click();
  await page.getByRole('button', { name: 'Account menu' }).waitFor();
}

/** Waits until no view transition runs. */
export async function settled(page: Page): Promise<void> {
  await page.waitForFunction(() => !document.documentElement.matches(':active-view-transition'));
}
