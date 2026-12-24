import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8772';

let server: ChildProcess;

test.beforeAll(async () => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8772',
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
  await expect(page.getByRole('listitem', { name: 'Paper Comet' })).toBeVisible();
});

test('a series shows its seasons, episodes and files', async ({ page }) => {
  // Anywhere on the card, here its artwork.
  await page.getByRole('listitem', { name: 'Copper Valley' }).click({ position: { x: 20, y: 20 } });
  await expect(page.getByRole('heading', { name: 'Copper Valley' })).toBeVisible();
  await expect(page.getByText(/Season 2 · 1 of 5 episodes/)).toBeVisible();
  await page.getByText(/Season 1 · 5 of 5 episodes/).click();
  await expect(
    page.getByRole('cell', { name: /✓ Downloaded · WEBDL-1080p/ }).first(),
  ).toBeVisible();
  await expect(page.getByRole('cell', { name: '✗ Missing' }).first()).toBeVisible();
  await expect(page.getByRole('cell', { name: '◷ Not aired yet' }).first()).toBeVisible();
  await page.getByRole('link', { name: 'Back to the library' }).click();
  await expect(page.getByRole('listitem', { name: 'Copper Valley' })).toBeVisible();
});

test('a movie shows its files, people and other titles', async ({ page }) => {
  await page.getByRole('link', { name: 'Seven Winters of Salt' }).click();
  await expect(page.getByRole('heading', { name: 'Seven Winters of Salt' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Seven Winters of Salt.mkv' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Ada Fictional' })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Director' })).toBeVisible();
  await expect(page.getByRole('cell', { name: /working title/ })).toBeVisible();

  await page.getByRole('link', { name: 'Back to the library' }).click();
  await page.getByRole('link', { name: 'The Quiet Cartographer' }).click();
  await expect(page.getByText(/ min · .*✗ Missing files/)).toBeVisible();
});

test('the collections of every Radarr are listed', async ({ page }) => {
  await page.getByRole('link', { name: 'Collections' }).click();
  const section = page.getByRole('region', { name: 'Radarr 4K' });
  await section.getByText(/Demo Collection · 1 of 2/).click();
  await expect(section.getByText('The Missing Reel (2031) · ✗ Not in the library')).toBeVisible();
  await expect(section.getByText(/✓ In the library/)).toBeVisible();

  await page.route('**/collection', (route) => route.fulfill({ json: [] }));
  await page.getByRole('link', { name: 'Library' }).click();
  await page.getByRole('link', { name: 'Collections' }).click();
  await expect(page.getByText('No collection.').first()).toBeVisible();

  await page.route('**/collection', (route) =>
    route.fulfill({ status: 502, json: { error: 'upstream_failed' } }),
  );
  // Without reloading, which would lose the coverage counters.
  await page.getByRole('link', { name: 'Library' }).click();
  await page.getByRole('link', { name: 'Collections' }).click();
  await expect(page.getByText('Something went wrong').first()).toBeVisible();
  await page.route('**/api/unified/health', (route) => route.fulfill({ json: { instances: [] } }));
  await page.getByRole('link', { name: 'System status' }).click();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await page.getByRole('link', { name: 'Collections' }).click();
  await expect(page.getByText('No instance is configured.')).toBeVisible();
});

test('a title that cannot be read says so', async ({ page }) => {
  await page.route('**/series/1', (route) =>
    route.fulfill({ status: 502, json: { error: 'upstream_failed' } }),
  );
  await page.getByRole('link', { name: 'The Lighthouse Ledger' }).click();
  await expect(page.getByRole('alert')).toContainText('Something went wrong');

  await page.route('**/api/unified/health', (route) => route.fulfill({ json: { instances: [] } }));
  await page.reload();
  await expect(page.getByText('✗ This instance cannot be reached.')).toBeVisible();
});
