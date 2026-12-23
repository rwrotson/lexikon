import { expect, test } from './fixtures';
import { logIn } from './session';
import { APP_NAME } from '../src/shared/config/app-name.ts';

test('asks to log in, returns to the requested page, and logs out', async ({ page }) => {
  await page.goto('/words?status=new');
  await expect(page).toHaveURL(/\/login\?redirect=/);
  await expect(page).toHaveTitle(`Log in · ${APP_NAME}`);

  const login = page.waitForRequest(/\/auth\/login\?/);
  await page.getByRole('button', { name: 'Log in' }).click();
  expect(new URL((await login).url()).search).toBe('?next=%2Fwords%3Fstatus%3Dnew');

  await expect(page).toHaveURL('/words?status=new');
  await expect(page.getByRole('heading', { name: 'Words' })).toBeVisible();
  await expect(page).toHaveTitle(`Words · ${APP_NAME}`);

  // The session survives a reload, like the gateway's cookie.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Words' })).toBeVisible();

  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('menuitem', { name: 'Log out' }).click();
  await expect(page.getByRole('button', { name: 'Log in' })).toBeVisible();
});

test('explains a failed log-in and waits for the user', async ({ page }) => {
  await page.goto('/?login_error=denied');

  await expect(page).toHaveURL('/login?login_error=denied');
  await expect(page.getByRole('alert')).toHaveText('The login was cancelled.');
  await page.getByRole('button', { name: 'Log in' }).click();
  await expect(page).toHaveURL('/');
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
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
