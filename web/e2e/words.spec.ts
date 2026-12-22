import { expect, test } from './fixtures';
import { logIn } from './session';

test.describe('editing words', () => {
  // The duplicate check answers 409, which Chrome logs as a failed resource.
  test.use({ allowedBrowserErrors: [/status of 409/] });

  test('searches, adds, edits, and deletes a word', async ({ page }) => {
    await logIn(page, '/words');
    const list = page.getByRole('list', { name: 'Word list' });
    await expect(list.getByRole('article')).toHaveCount(5);

    await page.getByRole('searchbox', { name: 'Search' }).fill('дом');
    await expect(page).toHaveURL(/q=/);
    await expect(list.getByRole('article')).toHaveCount(1);
    await page.getByRole('button', { name: 'Filters' }).click();
    await page.getByRole('button', { name: 'Mature' }).click();
    await expect(page.getByText('No words match these filters.')).toBeVisible();

    await page.getByRole('link', { name: 'Add word' }).first().click();
    await page.getByRole('textbox', { name: 'Word' }).fill('Baum');
    await page.getByRole('combobox', { name: 'Language' }).fill('de');
    await page.getByRole('combobox', { name: 'Language' }).press('Enter');
    await page.getByRole('textbox', { name: 'Translation' }).fill('дерево');
    await page.getByRole('textbox', { name: 'Context' }).fill('Der Baum ist hoch.');
    await page.getByRole('button', { name: 'Add word' }).click();
    await expect(page.getByText('Saved “Baum”.')).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue('German');

    await page.getByRole('button', { name: 'Add word' }).click();
    await expect(page.getByText('Enter the word')).toBeVisible();
    await page.getByRole('textbox', { name: 'Word' }).fill('haus');
    await page.getByRole('textbox', { name: 'Translation' }).fill('дом');
    await page.getByRole('button', { name: 'Add word' }).click();
    await expect(page.getByRole('alert')).toHaveText('“haus” is already in your words');

    await page.getByRole('link', { name: 'All words' }).click();
    await page.getByRole('link', { name: 'Baum' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Baum' })).toBeVisible();
    await expect(page.locator('mark')).toHaveText('Baum');

    await page.getByRole('button', { name: 'Edit translation' }).click();
    await page.getByRole('textbox', { name: 'Translation' }).fill('дерево, ствол');
    await page.getByRole('textbox', { name: 'Translation' }).press('Enter');
    await expect(page.getByRole('article', { name: 'Baum' }).last()).toContainText('дерево, ствол');

    await page.getByRole('button', { name: 'Delete word' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete' }).click();
    await expect(page).toHaveURL('/words');
    await expect(list.getByRole('article', { name: 'Baum' })).toBeHidden();
  });
});

test('shows a word with its dictionary entry', async ({ page }) => {
  await logIn(page, '/words');

  await page.getByRole('link', { name: 'Haus' }).click();

  await expect(page.getByRole('region', { name: 'Dictionary' })).toContainText('household, family');
  await expect(page.getByText('Not reviewed yet.')).toBeVisible();
});

test('refreshes a saved dictionary entry', async ({ page }) => {
  await logIn(page, '/words');
  await page.getByRole('link', { name: 'Haus' }).click();

  const dictionary = page.getByRole('region', { name: 'Dictionary' });
  await expect(dictionary).not.toContainText('hausen');
  await dictionary.getByRole('button', { name: 'Refresh from dictionary' }).click();
  await expect(dictionary).toContainText('Related terms');
  await expect(dictionary).toContainText('hausen');
});

test('adds a dictionary lemma with an automatic translation and saves its article', async ({
  page,
}) => {
  await logIn(page, '/words/new');

  await page.getByRole('textbox', { name: 'Word' }).fill('Bäume');
  await page.getByRole('combobox', { name: 'Language' }).fill('de');
  await page.getByRole('combobox', { name: 'Language' }).press('Enter');

  await expect(page.getByRole('textbox', { name: 'Word' })).toHaveValue('Baum');
  await expect(page.getByRole('textbox', { name: 'Translation' })).toHaveValue('дерево');
  await expect(page.getByText('a tree', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add word' }).click();
  await expect(page.getByText('Saved “Baum”.')).toBeVisible();

  await page.getByRole('link', { name: 'All words' }).click();
  await page.getByRole('link', { name: 'Baum' }).click();

  const dictionary = page.getByRole('region', { name: 'Dictionary' });
  await expect(dictionary).toContainText('plural of Baum');
  await expect(dictionary).toContainText('a tree');
});

const HAUS = '/words/0d9f1d2c-4d1b-4c55-9a43-0a2a5b0c0001';

test('edits a word in place and keeps typed text when moving to another', async ({ page }) => {
  await logIn(page, HAUS);
  const word = page.getByRole('article', { name: 'Haus' }).last();

  // A click elsewhere saves and still reaches its target.
  await page.getByRole('button', { name: 'Add notes' }).click();
  await page.getByRole('textbox', { name: 'Notes' }).fill('Plural with an umlaut');
  await page.getByRole('button', { name: 'Edit translation' }).click();
  await expect(page.getByRole('textbox', { name: 'Translation' })).toBeFocused();
  await expect(word).toContainText('Plural with an umlaut');

  // An invalid text blocks leaving the word.
  await page.getByRole('textbox', { name: 'Translation' }).fill('');
  await page.getByRole('link', { name: 'verschlafen' }).click();
  await expect(page.getByText('Enter a translation')).toBeVisible();
  await expect(page).toHaveURL(HAUS);

  // A valid one is saved on the way.
  await page.getByRole('textbox', { name: 'Translation' }).fill('дом, изба');
  await page.getByRole('link', { name: 'verschlafen' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'verschlafen' })).toBeVisible();
  await page.getByRole('button', { name: 'Previous' }).click();
  await expect(word).toContainText('дом, изба');

  await page.keyboard.press('e');
  await page.getByRole('textbox', { name: 'Translation' }).press('Escape');
  await expect(page.getByRole('button', { name: 'Edit translation' })).toBeFocused();
});

test('adds a synonym from the entry, links it, and undoes', async ({ page }) => {
  await logIn(page, HAUS);
  const dictionary = page.getByRole('region', { name: 'Dictionary' });

  await dictionary.getByRole('button', { name: 'Add “Gebäude”' }).first().click();
  const link = dictionary.getByRole('link', { name: 'Gebäude' }).first();
  await expect(link).toBeVisible();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(dictionary.getByRole('button', { name: 'Add “Gebäude”' }).first()).toBeVisible();

  await dictionary.getByRole('button', { name: 'Add “Gebäude”' }).first().click();
  await link.click();
  await expect(page.getByRole('heading', { level: 1, name: 'Gebäude' })).toBeVisible();
});

test('trains one word from its page', async ({ page }) => {
  await logIn(page, HAUS);

  await page.getByRole('link', { name: 'Train now' }).click();

  await expect(page).toHaveURL(/\/review\?ids=/);
});
