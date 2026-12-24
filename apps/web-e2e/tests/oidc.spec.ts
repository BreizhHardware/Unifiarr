import { startFakeProvider } from './fake-oidc';
import { expect, test } from './fixtures';

test.describe.configure({ mode: 'serial' });

let provider: Awaited<ReturnType<typeof startFakeProvider>>;

test.beforeAll(async () => {
  provider = await startFakeProvider();
});

test.afterAll(async () => {
  await provider.stop();
});

test('an allowed user signs in with single sign-on', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in with single sign-on' }).click();
  await expect(page.getByRole('status')).toHaveText('✓ Signed in as carol');
});

test('a user outside the allow-list is refused', async ({ page }) => {
  provider.user.groups = ['guests'];
  await page.goto('/');
  await page.getByRole('link', { name: 'Sign in with single sign-on' }).click();
  await expect(page.getByRole('alert')).toContainText('not allowed');
});

test('a forged answer is refused', async ({ page }) => {
  await page.goto('/api/auth/oidc/callback?code=good&state=forged');
  await expect(page.getByRole('alert')).toContainText('Single sign-on failed');
});
