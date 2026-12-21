import { expect, test } from './fixtures';
import { logIn } from './session';

test('saves account settings and uses them across the web interface', async ({ page }) => {
  await logIn(page, '/settings');
  await page.getByRole('checkbox', { name: 'Show dictionary sources' }).uncheck();
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark');
  await page.getByRole('textbox', { name: 'Default word language' }).fill('de');
  await page.getByRole('checkbox', { name: 'Show context before the answer' }).uncheck();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await expect(page.getByRole('status')).toHaveText('Settings saved.');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('checkbox', { name: 'Show dictionary sources' })).not.toBeChecked();

  await page.getByRole('link', { name: 'Add word' }).click();
  await expect(page.getByRole('textbox', { name: 'Language' })).toHaveValue('de');
  await page.getByRole('textbox', { name: 'Word', exact: true }).fill('Haus');
  const preview = page.getByRole('complementary', { name: 'Dictionary entry' });
  await expect(preview.getByText('Sources', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Words', exact: true }).click();
  await page.getByRole('link', { name: /Haus/ }).click();
  await expect(page.getByText('Sources', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Review', exact: true }).click();
  const card = page.getByRole('article', { name: 'Flashcard' });
  await expect(card.getByText('Saved from Safari')).toBeHidden();
  await card.getByRole('button', { name: /Show answer/ }).click();
  await expect(card.getByText('Saved from Safari')).toBeVisible();
  const sources = page.getByText('Sources', { exact: true });
  await sources.click();
  await expect(page.getByRole('list', { name: 'Sources' })).toBeVisible();
});
