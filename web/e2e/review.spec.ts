import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';
import { logIn } from './session';
import { installVoices, spokenWords } from './speech';

const HAUS = '0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0001';
const FERNWEH = '0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0005';
const chosen = (...ids: string[]): string =>
  `/review?ids=${encodeURIComponent(JSON.stringify(ids))}`;

async function start(page: Page, exercise = 'Flashcard'): Promise<void> {
  await page.getByRole('radio', { name: exercise, exact: true }).check();
  await page.getByRole('button', { name: 'Start review' }).click();
  await expect(page.getByRole('progressbar', { name: 'Session progress' })).toBeVisible();
}

const input = (page: Page) => page.getByRole('textbox', { name: /Type the word in/ });
const card = (page: Page, exercise: string) => page.getByRole('article', { name: exercise });

test('reviews the queue with flashcards and the keyboard', async ({ page }) => {
  await logIn(page);
  await expect(page.getByText('4 words waiting')).toBeVisible();
  await page.getByRole('link', { name: 'Start review' }).click();
  await expect(page.getByText('4 words')).toBeVisible();
  await expect(page.getByText('2 due and 2 new.')).toBeVisible();
  await start(page);

  const flashcard = card(page, 'Flashcard');
  await expect(page.getByText('0 of 4 done')).toBeVisible();
  await expect(flashcard.getByRole('heading', { name: 'Haus' })).toBeVisible();
  await expect(flashcard.getByText('дом', { exact: true })).toBeHidden();
  await flashcard.getByRole('button', { name: /Show answer/ }).click();
  await expect(flashcard.getByText('дом', { exact: true })).toBeVisible();
  await flashcard.getByRole('button', { name: /^Good.*15 days/ }).click();

  for (const done of [1, 2, 3]) {
    await expect(page.getByText(`${String(done)} of 4 done`)).toBeVisible();
    await page.keyboard.press('Space');
    await page.keyboard.press(String(done + 1));
  }
  await expect(page.getByRole('heading', { name: 'Session finished' })).toBeVisible();
  await expect(page.getByText('4 of 4 words recalled at the first try.')).toBeVisible();

  await page.getByRole('button', { name: 'New session' }).click();
  await expect(page.getByText('All caught up')).toBeVisible();
  await page.getByRole('link', { name: 'Lexikon' }).click();
  await expect(page.getByText('All caught up')).toBeVisible();
  await expect(page.getByRole('link', { name: /Start review|^Review / })).toHaveCount(0);
});

test('presets the language and the exercise and keeps them in the URL', async ({ page }) => {
  await logIn(page, '/review?language=fr&exercise=typing');

  await expect(page.getByRole('heading', { name: 'Review · French' })).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Typing' })).toBeChecked();
  await page.getByRole('radio', { name: 'Cloze' }).check();
  await expect(page).toHaveURL(/language=fr&exercise=cloze/);
  await page.getByRole('radio', { name: /German/ }).check();
  await expect(page).toHaveURL(/language=de/);

  // The exercise is remembered without the URL too.
  await page.goto('/review');
  await expect(page.getByRole('radio', { name: 'Cloze' })).toBeChecked();
});

test('types words, returns a forgotten one, and undoes the final answer', async ({ page }) => {
  await logIn(page, '/review?language=de');
  await start(page, 'Typing');

  await expect(card(page, 'Typing').getByRole('heading', { name: 'дом' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText('Haus');
  await expect(input(page)).toBeFocused();
  await page.keyboard.type('Maus');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: /Not quite/ })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByText('0 of 2 done')).toBeVisible();
  await expect(input(page)).toBeFocused();
  await page.keyboard.type('VERSCHLAFEN');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: 'Correct' })).toBeFocused();
  await page.keyboard.press('Enter');

  await expect(page.getByText('1 of 2 done')).toBeVisible();
  await expect(page.getByText('Repeat', { exact: true })).toBeVisible();
  await expect(input(page)).toBeFocused();
  await page.keyboard.type('haus');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.getByText('1 of 2 words recalled at the first try.')).toBeVisible();

  await page.keyboard.press('u');
  await expect(page.getByText('1 of 2 done')).toBeVisible();
  await expect(page.getByRole('group', { name: 'Correct' })).toBeVisible();
  await page.keyboard.press('Enter');

  await page.getByRole('link', { name: 'Haus' }).click();
  const history = page.getByRole('region', { name: 'Review history' });
  await expect(history.getByRole('listitem')).toHaveCount(1);
  await expect(history).toContainText('Typing: Again');
});

test('fills gaps and accepts missing accents as hard', async ({ page }) => {
  await logIn(page, '/review?language=fr');
  await start(page, 'Cloze');

  const cloze = card(page, 'Cloze');
  await expect(cloze.getByRole('heading')).toHaveText('Il aime blank le long de la Seine.');
  await expect(cloze.getByText('бродить, прогуливаться')).toBeVisible();
  await input(page).fill('flaner');
  await page.getByRole('button', { name: /^Check/ }).click();
  await expect(page.getByRole('group', { name: /Almost: check the accents/ })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.getByText('100%')).toBeVisible();

  await page.getByRole('button', { name: /^Undo/ }).click();
  await expect(page.getByRole('button', { name: /^Hard/ })).toBeEnabled();
});

test('plays recordings and voices without showing the word', async ({ page }) => {
  await installVoices(page, ['de-DE']);
  await logIn(page, '/review?language=de');
  await start(page, 'Listening');

  await expect(page.getByRole('button', { name: 'Play the word' })).toBeVisible();
  await expect(page.locator('main')).not.toContainText(/Haus|дом/);
  await page.keyboard.type('Haus');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('group', { name: 'Correct' })).toBeVisible();
  await expect(page.getByText('дом', { exact: true })).toBeVisible();
  // The recording was allowed by the CSP, so the voice stayed silent.
  expect(await spokenWords(page)).toEqual([]);
  await page.keyboard.press('Enter');

  await expect(page.getByText('1 of 2 done')).toBeVisible();
  await expect.poll(() => spokenWords(page)).toEqual(['verschlafen']);
});

test('shows a flashcard when there is no voice', async ({ page }) => {
  await installVoices(page, []);
  await logIn(page, '/review?language=fr');
  await start(page, 'Listening');

  await expect(card(page, 'Flashcard')).toContainText('No recording or French voice');
});

test('keeps the schedule of words practised before they are due', async ({ page }) => {
  await logIn(page, chosen(HAUS, FERNWEH));
  await expect(page.getByText('2 chosen words')).toBeVisible();
  await expect(page.getByText(/1 answer will count towards the schedule/)).toBeVisible();
  await start(page);

  await page.keyboard.press('Space');
  await page.keyboard.press('3');
  await expect(page.getByText('Practice', { exact: true })).toBeVisible();
  await page.keyboard.press('Space');
  await page.keyboard.press('1');
  await expect(page.getByText('Repeat', { exact: true })).toBeVisible();
  await page.keyboard.press('Space');
  await page.keyboard.press('3');

  await expect(page.getByText(/1 answer was practice/)).toBeVisible();
  await page.getByRole('link', { name: 'Fernweh' }).click();
  await expect(page.getByText('Not reviewed yet.')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Word', exact: true }).getByText('due in 12 days'),
  ).toBeVisible();
});
