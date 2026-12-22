import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { logIn } from './session';

const list = (page: Page) => page.getByRole('list', { name: 'Word list' });

/** Adds words through the mock API, newest last. */
const seed = (page: Page, count: number) =>
  page.evaluate(async (total) => {
    for (let index = 0; index < total; index += 1) {
      await fetch('/api/v1/words', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: `Wort ${String(index)}`,
          language: 'de',
          translation: `слово ${String(index)}`,
        }),
      });
    }
  }, count);

/** Opens or closes the filter panel. */
const openFilters = (page: Page) => page.getByRole('button', { name: /^Filters/ }).click();

/** Shows new words through a filter not loaded yet; a page reload would reset the mock words. */
const showNew = async (page: Page) => {
  await openFilters(page);
  await page.getByRole('button', { name: 'New', exact: true }).click();
  await openFilters(page);
};

test('keeps the filters in the URL', async ({ page }) => {
  await logIn(page, '/words?difficult=nope&sort=unknown');
  await expect(list(page).getByRole('article')).toHaveCount(5);

  await page.getByRole('button', { name: /^German/ }).click();
  // The next control builds on the filters shown, which change once the list has loaded.
  await expect(list(page).getByRole('article')).toHaveCount(3);
  await page.getByRole('combobox', { name: 'Sort' }).selectOption('text');
  await expect(page).toHaveURL(/language=de/);
  await expect(page).toHaveURL(/sort=text/);
  await expect(list(page).getByRole('article')).toHaveCount(3);

  await openFilters(page);
  await page.getByRole('button', { name: /^Difficult/ }).click();
  await expect(page.getByText('No words match these filters.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL('/words?sort=text');
});

test('shows a word next to the list and steps through words', async ({ page }) => {
  await logIn(page, '/words?language=de');
  await expect(page.getByText('No word open')).toBeVisible();

  await page.getByRole('link', { name: 'Haus' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
  await expect(list(page)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Haus', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await page.keyboard.press('j');
  await expect(page.getByRole('heading', { level: 1, name: 'verschlafen' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'verschlafen' })).toBeFocused();
  await expect(page).toHaveURL(/language=de/);
  await page.keyboard.press('ArrowUp');
  await expect(page.getByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
});

test('loads words on scroll and keeps the place when one is opened', async ({ page }) => {
  await logIn(page, '/words');
  await seed(page, 45);
  await showNew(page);
  await expect(list(page).getByRole('article').first()).toHaveAccessibleName('Wort 44');

  await expect(async () => {
    await list(page).getByRole('article').last().scrollIntoViewIfNeeded();
    await expect(list(page).getByRole('article')).toHaveCount(47, { timeout: 500 });
  }).toPass();
  const link = page.getByRole('link', { name: 'Wort 10', exact: true });
  await link.scrollIntoViewIfNeeded();
  const before = await link.boundingBox();
  await link.click();

  await expect(page.getByRole('heading', { level: 1, name: 'Wort 10' })).toBeVisible();
  await expect(list(page).getByRole('article')).toHaveCount(47);
  expect((await link.boundingBox())?.y).toBe(before?.y);
});

test('switches between the list and the word on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 700 });
  await logIn(page, '/words');
  await seed(page, 18);
  await showNew(page);
  await expect(list(page).getByRole('article').first()).toHaveAccessibleName('Wort 17');
  const link = page.getByRole('link', { name: 'Wort 3', exact: true });
  await link.scrollIntoViewIfNeeded();
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(0);

  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Wort 3' })).toBeVisible();
  await expect(list(page)).toBeHidden();
  await page.getByRole('link', { name: /All words/ }).click();

  await expect(list(page)).toBeVisible();
  await expect(link).toBeFocused();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);

  await link.click();
  await expect(list(page)).toBeHidden();
  await page.goBack();
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);
});

test('tags and deletes selected words', async ({ page }) => {
  await logIn(page, '/words');
  await page.getByRole('link', { name: 'Haus' }).click();
  await page.getByRole('checkbox', { name: 'Select Haus' }).check();
  await page.getByRole('checkbox', { name: 'Select serendipity' }).click({ modifiers: ['Shift'] });
  await expect(page.getByRole('status', { name: 'Selection' })).toHaveText('4 words selected');

  const bar = page.getByRole('region', { name: 'Selection actions' });
  await bar.getByRole('button', { name: 'Tag' }).click();
  await bar.getByRole('combobox', { name: 'Tags' }).fill('trip');
  await page.keyboard.press('Enter');
  await bar.getByRole('button', { name: 'Add tags' }).click();
  await openFilters(page);
  await expect(page.getByRole('button', { name: /^#trip 4/ })).toBeVisible();
  await openFilters(page);

  await bar.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();

  await expect(list(page).getByRole('article')).toHaveCount(1);
  await expect(page).toHaveURL('/words');
  await expect(page.getByText('No word open')).toBeVisible();
});

test('trains the selected words and never hides a focused row', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 600 });
  await logIn(page, '/words');
  await page.getByRole('checkbox', { name: 'Select Haus' }).check();

  const bar = page.getByRole('region', { name: 'Selection actions' });
  for (let step = 0; step < 12; step += 1) {
    await page.keyboard.press('Tab');
    const covered = await page.evaluate(() => {
      const focused = document.activeElement;
      const region = document.querySelector('[aria-label="Selection actions"]');
      if (!focused || !region || region.contains(focused) || !focused.closest('li')) {
        return false;
      }
      return focused.getBoundingClientRect().bottom > region.getBoundingClientRect().top;
    });
    expect(covered).toBe(false);
  }

  await bar.getByRole('link', { name: 'Train' }).click();
  await expect(page).toHaveURL(/\/review\?ids=/);
});

test('hides translations for a self-check', async ({ page }) => {
  await logIn(page, '/words');
  const row = list(page).getByRole('article', { name: 'Haus' });
  await openFilters(page);
  await page.getByRole('switch', { name: /Self-check/ }).click();
  await openFilters(page);
  await expect(page.getByRole('button', { name: /turn self-check off/ })).toBeVisible();
  await expect(row).not.toContainText('дом');

  await row.hover();
  await expect(row).toContainText('дом');
  await page.mouse.move(0, 0);
  await expect(row).not.toContainText('дом');
  await row.getByRole('link', { name: 'Haus' }).focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(row).toContainText('дом');
  await page.keyboard.press('Tab');
  await expect(row).not.toContainText('дом');
  await row.getByRole('button', { name: 'Show translation of Haus' }).click();
  await page.mouse.move(0, 0);
  await expect(row).toContainText('дом');

  await page.reload();
  await expect(row).not.toContainText('дом');
});

for (const [width, height, rows] of [
  [1440, 900, 4],
  [400, 850, 2],
] as const) {
  test(`shows ${String(rows)} compact rows without scrolling at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    await logIn(page, '/words');
    const shown = list(page).getByRole('article');
    await expect(shown.nth(rows - 1)).toBeInViewport({ ratio: 1 });
    expect((await shown.first().boundingBox())?.height).toBeLessThanOrEqual(72);
  });
}
