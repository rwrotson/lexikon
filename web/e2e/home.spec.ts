import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { logIn } from './session';

const HAUS = '0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0001';

/** Calls the mock API from the page, where the service worker answers. */
async function api(page: Page, method: string, path: string, body?: unknown): Promise<void> {
  const status = await page.evaluate(
    async (request) => {
      const response = await fetch(`/api/v1${request.path}`, {
        method: request.method,
        headers: { 'Content-Type': 'application/json' },
        ...(request.body === undefined ? {} : { body: JSON.stringify(request.body) }),
      });
      return response.status;
    },
    { method, path, body },
  );
  expect(status).toBeLessThan(300);
}

const goHome = (page: Page) => page.getByRole('link', { name: 'Lexikon' }).click();

test('starts a review of one language from its deck', async ({ page }) => {
  await logIn(page);

  const german = page.getByRole('article', { name: 'German' });
  await expect(german).toContainText('33% mature, 1 of 3 words');
  await expect(page.getByRole('heading', { name: 'Difficult words' })).toHaveCount(0);
  await german.getByRole('link', { name: 'Review German' }).click();

  await expect(page).toHaveURL('/review?language=de');
  await expect(page.getByRole('radio', { name: /German/ })).toBeChecked();
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`lists difficult words and trains them, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    // The not-found page loads no word data, so the home page reads it after the changes.
    await logIn(page, '/missing');
    for (let answer = 0; answer < 2; answer += 1) {
      await api(page, 'POST', `/words/${HAUS}/reviews`, { grade: 1, exercise_type: 'flashcard' });
    }
    await goHome(page);

    const difficult = page.getByRole('region', { name: 'Difficult words' });
    await expect(difficult.getByRole('link', { name: 'Haus' })).toHaveAttribute(
      'href',
      `/words/${HAUS}`,
    );
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze())
        .violations,
    ).toEqual([]);
    await difficult.getByRole('link', { name: 'Train difficult words' }).click();

    await expect(page).toHaveURL('/review?difficult=true');
    await expect(page.getByText('1 difficult word')).toBeVisible();
  });

  test(`invites to add a word to an empty dictionary, ${colorScheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme });
    await logIn(page, '/missing');
    for (const id of [1, 2, 3, 4, 5]) {
      await api(page, 'DELETE', `/words/${HAUS.slice(0, -1)}${String(id)}`);
    }
    await goHome(page);

    await expect(page.getByText('No words yet')).toBeVisible();
    expect(
      (await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag22aa']).analyze())
        .violations,
    ).toEqual([]);
    await page.getByRole('link', { name: 'Add your first word' }).click();
    await expect(page).toHaveURL('/words/new');
  });
}
