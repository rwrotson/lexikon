import { expect, test } from './fixtures';
import { logIn } from './session';

test('reviews the queue with the mouse and the keyboard', async ({ page }) => {
  await logIn(page);
  await expect(page.getByText('2 words to repeat and 2 new words to learn.')).toBeVisible();
  await page.getByRole('link', { name: 'Start review' }).click();

  const card = page.getByRole('article', { name: 'Flashcard' });
  await expect(page.getByText(/Card 1 of 4/)).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Haus' })).toBeVisible();
  await expect(card.getByText('дом', { exact: true })).toBeHidden();
  await card.getByRole('button', { name: /Show answer/ }).click();
  await expect(card.getByText('дом', { exact: true })).toBeVisible();
  await card.getByRole('button', { name: /^Good/ }).click();

  for (const position of [2, 3, 4]) {
    await expect(page.getByText(new RegExp(`Card ${String(position)} of 4`))).toBeVisible();
    await page.keyboard.press('Space');
    await page.keyboard.press(String(position));
  }
  await expect(page.getByText('Done: 4 words reviewed.')).toBeVisible();

  await page.getByRole('button', { name: 'Check for more' }).click();
  await expect(page.getByText('Nothing to review right now.')).toBeVisible();
  await page.getByRole('link', { name: 'Lexikon' }).click();
  await expect(page.getByText(/All caught up/)).toBeVisible();
});

test('reviews one language', async ({ page }) => {
  await logIn(page, '/review?language=fr');

  await expect(page.getByRole('heading', { name: 'Review · fr' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'flâner' })).toBeVisible();
  await expect(page.getByText(/Card 1 of 1/)).toBeVisible();
});
