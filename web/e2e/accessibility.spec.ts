import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { logIn } from './session';

const scan = (page: Page) =>
  new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze();

test('has no detectable accessibility violations on the log-in page', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

  expect((await scan(page)).violations).toEqual([]);
});

for (const path of [
  '/',
  '/words',
  '/words/new',
  '/words/0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0001',
  '/review',
  '/settings',
  '/missing',
]) {
  test(`has no detectable accessibility violations on ${path}`, async ({ page }) => {
    await logIn(page, path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: /Loading/ })).toHaveCount(0);

    expect((await scan(page)).violations).toEqual([]);
  });
}

test('has no violations with the answer shown and the delete dialog open in dark mode', async ({
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await logIn(page, '/review');
  await page.getByRole('button', { name: /Show answer/ }).click();
  await expect(page.getByRole('group', { name: 'How well did you recall it?' })).toBeVisible();
  expect((await scan(page)).violations).toEqual([]);

  await page.goto('/words/0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0001');
  await page.getByRole('button', { name: 'Delete word' }).click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  expect(
    (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa']).analyze()).violations,
  ).toEqual([]);
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no violations with the account menu and language list open, ${colorScheme}`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme });
    await logIn(page, '/words/new');

    await page.getByRole('button', { name: 'Account menu' }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    expect((await scan(page)).violations).toEqual([]);
    await page.keyboard.press('Escape');

    await page.getByRole('combobox', { name: 'Language' }).click();
    await expect(page.getByRole('listbox')).toBeVisible();
    expect((await scan(page)).violations).toEqual([]);
  });
}
