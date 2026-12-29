import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8787';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8787',
      UNIFIARR_DEMO: 'true',
      GOCOVERDIR: resolve('coverage/go'),
    },
  });
  await new Promise<void>((done) => {
    server.stderr!.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('"listening"')) done();
    });
  });
  await page.goto(url);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Settings', exact: true }).first().click();
  await page.getByRole('link', { name: 'Servers' }).click();
});

test.afterEach(async () => {
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
});

test('a server is tried, added, renamed and removed without a restart', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Add a server' }).click();
  await dialog.getByLabel('Type').selectOption('radarr');
  await dialog.getByLabel('Name').fill('Third');
  await dialog.getByLabel('Address').fill('http://radarr.demo.invalid');
  await dialog.getByLabel('API key').fill('any-key');
  await dialog.getByRole('button', { name: 'Test' }).click();
  await expect(dialog.getByRole('status')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();
  const row = page.getByRole('row', { name: /Third/ });
  await expect(row).toBeVisible();

  await row.getByRole('button', { name: 'Edit' }).click();
  await dialog.getByLabel('Name').fill('Renamed');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: /Renamed/ })).toBeVisible();

  page.on('dialog', (confirm) => void confirm.accept());
  await page.route(
    '**/api/connections/*',
    (route) => route.fulfill({ status: 409, json: { error: 'in_use' } }),
    { times: 1 },
  );
  await page
    .getByRole('row', { name: /Renamed/ })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page
    .getByRole('row', { name: /Renamed/ })
    .getByRole('button', { name: 'Delete' })
    .click();
  await expect(page.getByRole('row', { name: /Renamed/ })).toHaveCount(0);
});

test('what is wrong with a server is told', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Add a server' }).click();
  await dialog.getByLabel('Type').selectOption('bazarr');
  await dialog.getByLabel('Name').fill('Subs');
  await dialog.getByLabel('Address').fill('http://nowhere.invalid');
  await dialog.getByLabel('API key').fill('any-key');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await dialog.getByLabel('Type').selectOption('jellyfin');
  await dialog.getByRole('button', { name: 'Test' }).click();
  await expect(dialog.getByRole('status')).toContainText('✗');
  await dialog.getByRole('button', { name: 'Close' }).click();
  // A closed dialog has no role: wait for it to leave the page.
  await expect(page.locator('dialog')).toHaveCount(0);
});

test('a Seerr is tried and added', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await page.getByRole('button', { name: 'Add a server' }).click();
  await dialog.getByLabel('Type').selectOption('seerr');
  await dialog.getByLabel('Name').fill('Requests');
  await dialog.getByLabel('Address').fill('http://seerr.demo.invalid');
  await dialog.getByLabel('API key').fill('any-key');
  await dialog.getByRole('button', { name: 'Test' }).click();
  await expect(dialog.getByRole('status')).toContainText('✓');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: /Requests/ })).toBeVisible();
});
