import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8785';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8785',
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

test('subtitles of a movie are searched and deleted', async ({ page }) => {
  page.once('dialog', (confirm) => void confirm.dismiss());
  await page.goto(`${url}/movie/radarr/1`);
  const subtitles = page.getByRole('region', { name: 'Subtitles' });
  await subtitles.getByRole('button', { name: /^Delete / }).click();
  page.on('dialog', (confirm) => void confirm.accept());
  await subtitles.getByRole('button', { name: /^Delete / }).click();
  await expect(subtitles.getByText('Missing: English')).toBeVisible();
  await subtitles.getByRole('button', { name: /^Search Demo movie French/ }).click();
  await expect(subtitles.getByText('✓ French')).toBeVisible();
  await subtitles.getByRole('button', { name: /^Interactive search/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Download fr demosubs' }).click();
  await expect(dialog.getByText('✓ Request sent.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await expect(subtitles.getByText(/Missing/)).toHaveCount(0);
});

test('every missing subtitle of a series is searched at once', async ({ page }) => {
  const subtitles = page.getByRole('region', { name: 'Subtitles' });
  await page.goto(`${url}/series/sonarr/1`);
  await page.getByRole('button', { name: 'Search all missing subtitles' }).click();
  await expect(subtitles.getByText('✓ Request sent.')).toBeVisible();
});

test('what Bazarr still looks for is listed with what is wanted', async ({ page }) => {
  await page.goto(`${url}/wanted`);
  await expect(page.getByRole('link', { name: 'Demo movie' })).toBeVisible();
  await expect(page.getByText('And 119 more.')).toBeVisible();
});

test('the status shows Bazarr', async ({ page }) => {
  await page.goto(`${url}/system/status`);
  await expect(page.getByRole('heading', { name: 'Bazarr' })).toBeVisible();
});

test('a failure of Bazarr is told', async ({ page }) => {
  await page.route('**/api/instances/bazarr/api/**', (route) =>
    route.fulfill({ status: 502, json: {} }),
  );
  await page.goto(`${url}/wanted`);
  await expect(page.getByText('✗ Bazarr cannot be read.').first()).toBeVisible();
});

test('a failure of Bazarr is told on a movie', async ({ page }) => {
  await page.route('**/api/instances/bazarr/api/**', (route) =>
    route.fulfill({ status: 502, json: {} }),
  );
  await page.goto(`${url}/movie/radarr/1`);
  await expect(page.getByText('✗ Bazarr cannot be read.')).toBeVisible();
});
