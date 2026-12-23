import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { logIn } from './session';

const nav = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });

/** Records the types of every view transition the page starts. */
const recordTransitions = (page: Page) =>
  page.addInitScript(() => {
    const started: string[] = [];
    Object.assign(window, { startedTransitions: started });
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = (options) => {
      const transition = start(options);
      started.push(typeof options === 'object' ? (options.types ?? []).join(' ') : '');
      return transition;
    };
  });

const transitions = (page: Page) =>
  page.evaluate(() => (window as unknown as { startedTransitions: string[] }).startedTransitions);

/** Forgets the transitions of logging in. */
const forget = (page: Page) =>
  page.evaluate(() => {
    (window as unknown as { startedTransitions: string[] }).startedTransitions.length = 0;
  });

test('animates pages and the opened word, but not the filters', async ({ page }) => {
  await recordTransitions(page);
  await page.setViewportSize({ width: 400, height: 800 });
  await logIn(page);
  await forget(page);

  await nav(page, 'Words').click();
  await page.getByRole('button', { name: /^German/ }).click();
  await expect(page).toHaveURL(/language=de/);
  await page.getByRole('searchbox').fill('Hau');
  await expect(page).toHaveURL(/q=Hau/);
  await page.getByRole('link', { name: 'Haus', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Haus', exact: true })).toBeVisible();

  expect(await transitions(page)).toEqual(['page', 'word', 'word']);
});

test('keeps the two panes still', async ({ page }) => {
  await recordTransitions(page);
  await logIn(page, '/words');
  await forget(page);

  await page.getByRole('link', { name: 'Haus', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
  await page.keyboard.press('j');
  await expect(page.getByRole('heading', { level: 1, name: 'verschlafen' })).toBeVisible();
  await page.keyboard.press('k');
  await expect(page.getByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();

  expect(await transitions(page)).toEqual([]);
});

test('starts no transition with reduced motion', async ({ page }) => {
  await recordTransitions(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await logIn(page);
  await forget(page);

  await nav(page, 'Words').click();
  await expect(page.getByRole('list', { name: 'Word list' })).toBeVisible();
  await nav(page, 'Review').click();
  await expect(page.getByRole('button', { name: 'Start review' })).toBeVisible();

  expect(await transitions(page)).toEqual([]);
});

for (const width of [400, 1440]) {
  test(`stays usable without errors after quick navigation at ${String(width)} px`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    // Quick steps back can skip an entry; it must be a page of the app, not the log-in before it.
    await logIn(page);
    await nav(page, 'Words').click();
    await page.getByRole('link', { name: 'Haus', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();

    // Each navigation interrupts the transition of the one before.
    await page.evaluate(async () => {
      for (let step = 0; step < 6; step += 1) {
        history.back();
        await new Promise(requestAnimationFrame);
        history.forward();
        await new Promise(requestAnimationFrame);
      }
    });
    for (const key of ['j', 'j', 'k', 'k', 'j', 'k']) {
      await page.keyboard.press(key);
    }
    for (let round = 0; round < 3; round += 1) {
      for (const name of ['Review', 'Add word', 'Words']) {
        await nav(page, name).focus();
        await page.keyboard.press('Enter');
      }
    }

    await expect(page).toHaveURL('/words');
    await expect(page.getByRole('list', { name: 'Word list' })).toBeVisible();
    await page.getByRole('link', { name: 'Haus', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Haus' })).toBeVisible();
  });
}

test('saves or keeps an open field before a transition', async ({ page }) => {
  await recordTransitions(page);
  await page.setViewportSize({ width: 400, height: 800 });
  await logIn(page, '/words/0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0001');
  await page.getByRole('button', { name: 'Edit translation' }).click();
  await page.getByRole('textbox', { name: 'Translation' }).fill('');
  await forget(page);

  await nav(page, 'Review').click();
  await expect(page.getByText('Enter a translation')).toBeVisible();
  expect(await transitions(page)).toEqual([]);

  await page.getByRole('textbox', { name: 'Translation' }).fill('дом, изба');
  await nav(page, 'Review').click();
  await expect(page.getByRole('button', { name: 'Start review' })).toBeVisible();
  expect(await transitions(page)).toEqual(['page word']);
});
