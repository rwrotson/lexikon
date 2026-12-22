import { expect, test } from './fixtures';
import { logIn } from './session';

test('saves account settings and uses them across the web interface', async ({ page }) => {
  await logIn(page, '/settings');
  await page.getByRole('switch', { name: 'Show dictionary sources' }).click();
  await page.getByRole('radio', { name: 'Dark' }).click();
  await page.getByRole('combobox', { name: 'Default word language' }).fill('germ');
  await page.getByRole('option', { name: /German/ }).click();
  await page.getByRole('switch', { name: 'Show context before the answer' }).click();
  await expect(page.getByRole('status')).toHaveText('Settings saved.');

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.getByRole('switch', { name: 'Show dictionary sources' })).not.toBeChecked();

  await page.getByRole('link', { name: 'Add word' }).click();
  await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('German');
  await page.getByRole('textbox', { name: 'Word', exact: true }).fill('Haus');
  const preview = page.getByRole('complementary', { name: 'Dictionary entry' });
  await expect(preview.getByText('Sources', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Words', exact: true }).click();
  await page.getByRole('link', { name: /Haus/ }).click();
  await expect(page.getByText('Sources', { exact: true })).toBeVisible();

  await page.getByRole('link', { name: 'Review', exact: true }).click();
  await page.getByRole('button', { name: 'Start review' }).click();
  const card = page.getByRole('article', { name: 'Flashcard' });
  await expect(card.getByText('Saved from Safari')).toBeHidden();
  await card.getByRole('button', { name: /Show answer/ }).click();
  await expect(card.getByText('Saved from Safari')).toBeVisible();
  const sources = page.getByText('Sources', { exact: true });
  await sources.click();
  await expect(page.getByRole('list', { name: 'Sources' })).toBeVisible();
});

test('changes the theme from the account menu with the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 400, height: 800 });
  await logIn(page);

  const menu = page.getByRole('button', { name: 'Account menu' });
  await menu.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitemradio', { name: 'Dark' }).press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.keyboard.press('Escape');
  await expect(menu).toBeFocused();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
