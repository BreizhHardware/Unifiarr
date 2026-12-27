import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8786';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8786',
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

test('the cleanup is turned on, run dry, and spares a hearted movie', async ({ page }) => {
  await page.goto(`${url}/cleanup`);
  await page.getByLabel('Enable the cleanup').check();
  await page.getByLabel('Radarr', { exact: true }).check();
  await page.getByLabel('Sonarr', { exact: true }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Run the dry run' }).click();
  const dryRun = page.getByRole('region', { name: 'Dry run' });
  await expect(dryRun.getByRole('link', { name: 'Copper Valley' })).toBeVisible();
  await dryRun.getByRole('link', { name: 'Paper Comet' }).click();

  const heart = page.getByRole('button', { name: /Add to favourites/ });
  await heart.click();
  await expect(page.getByRole('button', { name: /♥ Favourite/ })).toBeVisible();
  await page.getByRole('link', { name: 'Cleanup' }).click();
  await page.getByRole('button', { name: 'Run the dry run' }).click();
  await expect(dryRun.getByRole('link', { name: 'Copper Valley' })).toBeVisible();
  await expect(dryRun.getByRole('link', { name: 'Paper Comet' })).toHaveCount(0);
});

test('a series can be hearted', async ({ page }) => {
  await page.goto(`${url}/series/sonarr/1`);
  await page.getByRole('button', { name: /Add to favourites/ }).click();
  await page.getByRole('button', { name: /♥ Favourite/ }).click();
  await expect(page.getByRole('button', { name: /Add to favourites/ })).toBeVisible();
});

test('a failure to read the rules is told', async ({ page }) => {
  await page.route('**/api/cleanup/rules', (route) => route.fulfill({ status: 502, json: {} }));
  await page.goto(`${url}/cleanup`);
  await expect(page.getByRole('alert')).toBeVisible();
});

test('a dry run says why nothing is judged', async ({ page }) => {
  await page.route('**/api/cleanup/preview', (route) =>
    route.fulfill({ status: 409, json: { error: 'history_empty' } }),
  );
  await page.request.put(`${url}/api/cleanup/rules`, { data: { enabled: true } });
  await page.goto(`${url}/cleanup`);
  await page.getByRole('button', { name: 'Run the dry run' }).click();
  await expect(page.getByText(/Nothing was ever played/)).toBeVisible();
});
