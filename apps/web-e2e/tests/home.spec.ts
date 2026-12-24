import { expect, test } from './fixtures';

test('the application loads and reaches its server', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Unifiarr' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('✓ Server online');
});

test('deep links serve the application', async ({ page }) => {
  await page.goto('/library');
  await expect(page.getByRole('heading', { name: 'Unifiarr' })).toBeVisible();
});

test('unknown API routes are not found', async ({ request }) => {
  const response = await request.get('/api/nope');
  expect(response.status()).toBe(404);
});

test('an unreachable server is reported', async ({ page }) => {
  await page.route('**/api/health', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByRole('status')).toHaveText('✗ Server unreachable');
});
