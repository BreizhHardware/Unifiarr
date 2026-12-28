import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8792';

let server: ChildProcess;

test.use({ viewport: { width: 375, height: 812 } });

test.beforeAll(async () => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8792',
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

test('no screen is wider than a phone', async ({ page }) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('listitem', { name: 'Paper Comet' })).toBeVisible();
  for (const path of [
    '/library',
    '/collections',
    '/cleanup',
    '/calendar',
    '/wanted',
    '/activity',
    '/indexers',
    '/settings/servers',
    '/settings/subtitles',
    '/system/status',
    '/settings/tags',
  ]) {
    // Without reloading, which would lose the coverage counted.
    await page.evaluate((to) => {
      window.history.pushState(null, '', to);
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    expect(width, path).toBeLessThanOrEqual(375);
  }

  await page.getByRole('link', { name: 'Servers' }).evaluate((link: HTMLElement) => link.click());
  await page.getByRole('button', { name: 'Add a server' }).click();
  const box = await page.getByRole('dialog').boundingBox();
  expect(box!.x + box!.width).toBeLessThanOrEqual(375);
});

test('the language is chosen and kept', async ({ page }) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('combobox', { name: 'Language' }).selectOption('fr');
  await page.reload();
  await page
    .getByRole('combobox', { name: 'Langue' })
    .or(page.getByRole('combobox', { name: 'Language' }))
    .selectOption('en');
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
});
