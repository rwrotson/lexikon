import { expect, test } from './fixtures';
import { logIn } from './session';
import { APP_NAME } from '../src/shared/config/app-name.ts';

test.describe('session', () => {
  // A wrong password answers 401, which Chrome logs as a failed resource.
  test.use({ allowedBrowserErrors: [/status of 401/] });

  test('asks to log in, returns to the requested page, and logs out', async ({ page }) => {
    await page.goto('/words?status=new');
    await expect(page).toHaveURL(/\/login\?redirect=/);
    await expect(page).toHaveTitle(`Log in · ${APP_NAME}`);

    await page.getByRole('textbox', { name: 'Email' }).fill('demo@example.com');
    await page.getByLabel('Password').fill('wrong');
    await page.getByRole('button', { name: 'Log in' }).click();
    await expect(page.getByRole('alert')).toHaveText('Wrong email or password');
    await page.getByLabel('Password').fill('demo');
    await page.getByRole('button', { name: 'Log in' }).click();

    await expect(page).toHaveURL('/words?status=new');
    await expect(page.getByRole('heading', { name: 'Words' })).toBeVisible();
    await expect(page).toHaveTitle(`Words · ${APP_NAME}`);

    // The session survives a reload, like the backend's cookie.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Words' })).toBeVisible();

    await page.getByRole('button', { name: 'Account menu' }).click();
    await page.getByRole('menuitem', { name: 'Log out' }).click();
    await expect(page.getByRole('form', { name: 'Log in' })).toBeVisible();
  });
});

test('serves deep links and shows not found for unknown URLs', async ({ page }) => {
  await logIn(page);

  await page.goto('/review');
  await expect(page.getByRole('heading', { name: 'Review' })).toBeVisible();

  await page.goto('/does-not-exist');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page).toHaveTitle(`Page not found · ${APP_NAME}`);

  // Dots in a segment do not make a route a static file.
  for (const path of ['/reports/v1.2', '/users/alice@example.com']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  }
});

test('switches the color theme', async ({ page }) => {
  await page.goto('/login');

  await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark');

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});
