import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8784';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8784',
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
});

test.afterEach(async () => {
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
});

test.describe.configure({ mode: 'serial' });

test('a guide profile is previewed, applied and restored', async ({ page }) => {
  page.on('dialog', (confirm) => void confirm.accept());
  // Someone else made a format of the same name: it takes a confirmation.
  await page.request.post(`${url}/api/instances/sonarr/api/v3/customformat`, {
    data: { name: 'Demo MULTi', specifications: [] },
  });
  await page.getByRole('link', { name: 'TRaSH Guides' }).click();
  const profile = page.getByRole('button', { name: 'Preview [French] HD Bluray + WEB' });
  await profile.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Will be created').first()).toBeVisible();

  const score = dialog.getByRole('spinbutton', { name: 'Score of Demo MULTi' });
  await score.fill('900');
  await score.blur();
  await expect(dialog.getByText('(guides: 500)')).toBeVisible();
  await dialog.getByRole('checkbox', { name: 'Demo HDR' }).click();
  await expect(dialog.getByText(/advise against scoring these together/)).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Quality definitions' }).selectOption('series');
  await expect(dialog.getByRole('heading', { name: 'Quality definitions' })).toBeVisible();
  await dialog.getByRole('combobox', { name: 'Standard episode format' }).selectOption('default');
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('✓ Saved.')).toBeVisible();
  await expect(page.getByText('✓ Applied')).toBeVisible();

  await profile.click();
  await expect(dialog.getByText('Unchanged').first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: /^Restore/ }).click();
  await expect(page.getByText('✓ Restored.')).toBeVisible();

  // The demonstration never refuses anything: the answers are faked.
  await profile.click();
  await page.route('**/apply', (route) =>
    route.fulfill({ status: 400, json: [{ errorMessage: 'Refused' }] }),
  );
  await dialog.getByRole('button', { name: 'Apply' }).click();
  await expect(dialog.getByText('Refused')).toBeVisible();
  await page.route('**/preview', (route) => route.fulfill({ status: 502, json: {} }));
  await dialog.getByRole('checkbox', { name: 'Demo x265' }).click();
  await expect(dialog.getByText('The request failed.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await profile.click();
  await expect(page.getByText('✗ The request failed.')).toBeVisible();
});

test('a restoration that fails is told, as are missing guides', async ({ page }) => {
  page.on('dialog', (confirm) => void confirm.accept());
  await page.route('**/api/trash/*/profiles', (route) =>
    route.fulfill({ json: { profiles: [], restorable: '2030-01-01T00:00:00Z' } }),
  );
  await page.route('**/rollback', (route) => route.fulfill({ status: 502, json: {} }));
  await page.getByRole('link', { name: 'TRaSH Guides' }).click();
  await page.getByRole('button', { name: /^Restore/ }).click();
  await expect(page.getByText('✗ The request failed.')).toBeVisible();
  await page.route('**/api/trash/*/profiles', (route) => route.fulfill({ status: 502, json: {} }));
  await page.getByRole('combobox', { name: 'Instance' }).selectOption('radarr');
  await expect(page.getByText(/cannot be read/)).toBeVisible();
});
