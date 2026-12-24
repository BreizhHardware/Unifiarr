import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

// A demonstration server gives healthy instances and one warning.
const url = 'http://127.0.0.1:8770';

let server: ChildProcess;

test.beforeAll(async () => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8770',
      UNIFIARR_DEMO: 'true',
      GOCOVERDIR: resolve('coverage/go'),
    },
  });
  await new Promise<void>((done) => {
    server.stderr!.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('"listening"')) done();
    });
  });
});

test.afterAll(async () => {
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
});

test.beforeEach(async ({ page }) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('status')).toHaveText('✓ Signed in as demo');
  await page.getByRole('link', { name: 'System status' }).click();
});

test('the instances are shown with their state and details', async ({ page }) => {
  await expect(page).toHaveURL(`${url}/system/status`);
  const sonarr = page.getByRole('listitem', { name: 'Sonarr' });
  await expect(sonarr).toContainText('✓ Healthy');
  await expect(sonarr).toContainText('● Live updates');

  const prowlarr = page.getByRole('listitem', { name: 'Prowlarr' });
  await expect(prowlarr).toContainText('⚠ Warnings: 1');
  await prowlarr.getByRole('button', { name: 'Details' }).click();
  const dialog = page.getByRole('dialog', { name: 'Prowlarr' });
  await expect(dialog).toContainText('This warning is part of the demonstration.');
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(dialog).toBeHidden();

  await sonarr.getByRole('button', { name: 'Details' }).click();
  await expect(page.getByRole('dialog')).toContainText('No warning.');
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Refresh' }).click();
});

test('sections are navigable, also on a small screen, and the theme is kept', async ({ page }) => {
  // Coverage counters restart with the page: reload first.
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('dark');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.getByRole('combobox', { name: 'Theme' }).selectOption('auto');
  await expect(page.locator('html')).not.toHaveAttribute('data-theme');

  await page.setViewportSize({ width: 400, height: 800 });
  await expect(page.getByRole('link', { name: 'Library' })).toBeHidden();
  await page.getByRole('button', { name: 'Menu' }).click();
  await page.getByRole('link', { name: 'Library' }).click();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
});

test('the page follows the events and recovers a lost connection', async ({ page }) => {
  await page.clock.install();
  let sockets = 0;
  await page.routeWebSocket('**/api/events', (socket) => {
    sockets += 1;
    if (sockets === 1) {
      socket.send('{"name":"health"}');
      void socket.close();
    }
  });
  await page.reload();
  await expect.poll(() => sockets).toBeGreaterThan(0);

  await page.route('**/api/unified/health', (route) =>
    route.fulfill({ status: 500, json: { error: 'internal' } }),
  );
  await expect
    .poll(async () => {
      await page.clock.runFor(6000);
      return sockets;
    })
    .toBeGreaterThan(1);
  await expect(page.getByRole('alert')).toContainText('Something went wrong');

  await page.route('**/api/unified/health', (route) =>
    route.fulfill({ status: 200, json: { instances: [] } }),
  );
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('No instance is configured.')).toBeVisible();
});

test('an ended session leads back to the sign-in page', async ({ page }) => {
  await expect(page.getByRole('listitem', { name: 'Sonarr' })).toBeVisible();
  await page.context().clearCookies();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('an unreachable instance is reported', async ({ page }) => {
  const instance = { type: 'sonarr', reachable: false, realtime: false, issues: [] };
  await page.route('**/api/unified/health', (route) =>
    route.fulfill({
      json: {
        instances: [
          { ...instance, id: 'down', name: 'Down', error: 'unreachable' },
          { ...instance, id: 'denied', name: 'Denied', error: 'unauthorized' },
        ],
      },
    }),
  );
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByRole('listitem', { name: 'Down' })).toContainText('✗ Unreachable');
  await expect(page.getByRole('listitem', { name: 'Denied' })).toContainText('✗ API key refused');
  await expect(page.getByRole('alert')).toContainText('Down, Denied');
});
