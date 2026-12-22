import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { logIn } from './session';
import { installVoices } from './speech';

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

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no violations during a review, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await installVoices(page, ['de-DE']);
    await logIn(page, '/review?language=de');

    for (const exercise of ['Typing', 'Cloze', 'Listening', 'Flashcard']) {
      await page.reload();
      await page.getByRole('radio', { name: exercise }).check();
      expect((await scan(page)).violations).toEqual([]);
      await page.getByRole('button', { name: 'Start review' }).click();
      await expect(page.getByRole('article', { name: exercise })).toBeVisible();
      expect((await scan(page)).violations).toEqual([]);
      await page.getByRole('button', { name: /I don’t know|Show answer/ }).click();
      await expect(page.getByRole('group', { name: 'How well did you recall it?' })).toBeVisible();
      expect((await scan(page)).violations).toEqual([]);
    }

    await page.keyboard.press('1');
    for (const done of [0, 1]) {
      await expect(page.getByText(`${String(done)} of 2 done`)).toBeVisible();
      await page.keyboard.press('Space');
      await page.keyboard.press('3');
    }
    await expect(page.getByRole('link', { name: 'Haus' })).toBeVisible();
    await expect(page.getByText(/within 24 hours/)).toBeVisible();
    expect((await scan(page)).violations).toEqual([]);
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`has no violations in the word list with two panes, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await logIn(page, '/words');
    await expect(page.getByRole('list', { name: 'Word list' })).toBeVisible();
    await page.getByRole('button', { name: /^Filters/ }).click();
    await expect(page.getByRole('button', { name: /^German/ })).toBeVisible();
    expect((await scan(page)).violations).toEqual([]);

    await page.getByRole('link', { name: 'Haus' }).click();
    await expect(page.getByText('Not reviewed yet.')).toBeVisible();
    expect((await scan(page)).violations).toEqual([]);

    await page.getByRole('checkbox', { name: 'Select Haus' }).check();
    await page.getByRole('button', { name: 'Tag' }).click();
    await expect(page.getByRole('form', { name: 'Add tags' })).toBeVisible();
    expect((await scan(page)).violations).toEqual([]);

    await page.getByRole('switch', { name: /Self-check/ }).click();
    expect((await scan(page)).violations).toEqual([]);
  });
}

test('has no violations with the delete dialog open in dark mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await logIn(page, '/words/0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0001');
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
