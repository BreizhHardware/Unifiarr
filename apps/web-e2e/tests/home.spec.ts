import { expect, test } from './fixtures';

const code = 'e2e-setup-code-0123';
const password = 'correct horse battery';

// The tests share one server: they run in order, from an empty database.
test.describe.configure({ mode: 'serial' });

test('the API needs a session', async ({ request }) => {
  expect((await request.get('/api/health')).status()).toBe(200);
  expect((await request.get('/api/nope')).status()).toBe(401);
});

test('the first account is created with the setup code', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Create the account' })).toBeVisible();

  await page.getByLabel('Setup code').fill('wrong');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Create the account' }).click();
  await expect(page.getByRole('alert')).toHaveText('✗ Wrong setup code.');

  await page.getByLabel('Setup code').fill(code);
  await page.getByRole('button', { name: 'Create the account' }).click();
  await expect(page.getByRole('status')).toHaveText('✓ Signed in as admin');

  // The session survives a reload, and unknown routes are now reachable.
  await page.reload();
  await expect(page.getByRole('status')).toHaveText('✓ Signed in as admin');
  expect((await page.request.get('/api/nope')).status()).toBe(404);
});

test('signing in and out', async ({ page }) => {
  await page.goto('/library');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password').fill('not the password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toHaveText('✗ Wrong username or password.');

  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('status')).toHaveText('✓ Signed in as admin');

  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  expect((await page.request.get('/api/nope')).status()).toBe(401);
});

test('repeated failures are slowed down', async ({ request }) => {
  const attempt = () =>
    request.post('/api/auth/login', { data: { username: 'mallory', password: 'guess' } });
  for (let index = 0; index < 5; index++) expect((await attempt()).status()).toBe(401);
  expect((await attempt()).status()).toBe(429);
});

test('writes from another site are refused', async ({ request }) => {
  const response = await request.post('/api/auth/logout', {
    headers: { 'Sec-Fetch-Site': 'cross-site' },
  });
  expect(response.status()).toBe(403);
});

test('an unreachable server is reported', async ({ page }) => {
  await page.route('**/api/auth/session', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('✗ Server unreachable');
});

test.describe('in French', () => {
  test.use({ locale: 'fr-FR' });

  test('the page declares its language and is usable', async ({ page }) => {
    await page.goto('/');
    await expect(page.locator('html')).toHaveAttribute('lang', 'fr');
    // The text comes from Crowdin: do not depend on it.
    await expect(page.locator('button[type="submit"]')).toBeVisible();
  });
});
