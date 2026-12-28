import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8791';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8791',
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
  await expect(page.getByRole('listitem', { name: 'Paper Comet' })).toBeVisible();
});

test.afterEach(async () => {
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
});

// Goes to a screen without reloading, which would lose the coverage counted.
const visit = (page: Page, path: string) =>
  page.evaluate((to) => {
    window.history.pushState(null, '', to);
    window.dispatchEvent(new PopStateEvent('popstate'));
  }, path);

test('monitoring and columns are changed from the library', async ({ page }) => {
  for (const title of ['Paper Comet', 'Orbit of Sparrows']) {
    const item = page.getByRole('listitem', { name: title }).first();
    const button = item.getByRole('button', { name: /onitor/ }).first();
    const before = await button.textContent();
    await button.click();
    await expect(button).not.toHaveText(before!);
  }
  await page.getByLabel('View').selectOption('table');
  await page.getByText('Columns').click();
  await page.getByRole('checkbox', { name: 'Year' }).uncheck();
  await expect(page.getByRole('columnheader', { name: 'Year' })).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Year' }).check();
  await expect(page.getByRole('columnheader', { name: 'Year' })).toBeVisible();
});

test('shortcuts, indexer search and unsaved changes', async ({ page }) => {
  await page.getByRole('heading', { name: 'Library' }).click();
  await page.keyboard.press('?');
  await expect(page.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeVisible();
  await page.getByRole('button', { name: 'Close' }).click();
  await page.keyboard.press('/');
  await expect(page.getByRole('searchbox', { name: 'Find a title' })).toBeFocused();
  await page.keyboard.type('demo');
  const search = page.getByRole('search');
  await search.locator('a[href="/indexers/list"]').first().click();
  await expect(page).toHaveURL(/indexers\/list/);

  await visit(page, '/cleanup');
  await page.getByRole('spinbutton').first().fill('12');
  // Closing the page asks too.
  const held = await page.evaluate(
    () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })),
  );
  expect(held).toBe(true);
  const library = page.getByRole('link', { name: 'Library' });
  page.once('dialog', (question) => void question.dismiss());
  await library.click();
  await expect(page).toHaveURL(/cleanup/);
  page.once('dialog', (question) => void question.accept());
  await library.click();
  await expect(page).toHaveURL(/library/);
});

test('system actions: cancel a command, restart and shut down', async ({ page }) => {
  await visit(page, '/system/tasks');
  await page.getByRole('button', { name: 'Cancel RSS Sync' }).first().click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();

  await visit(page, '/system/status');
  await page.getByRole('button', { name: 'Details' }).first().click();
  page.on('dialog', (question) => void question.accept());
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Restart' }).click();
  await expect(dialog.getByText('✓ Request sent.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Shut down' }).click();
});

test('episode details and collection options', async ({ page }) => {
  await page.getByRole('link', { name: 'Orbit of Sparrows' }).first().click();
  await page
    .getByRole('button', { name: /^Chapter / })
    .first()
    .click();
  await expect(page.getByRole('dialog')).toContainText('Season');
  await page.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('dialog')).toHaveCount(0);

  await visit(page, '/collections');
  const radarr = page.getByRole('region').first();
  await radarr.getByLabel('Sort by').selectOption('missing');
  await radarr.getByLabel('State').selectOption('unmonitored');
  await expect(radarr.getByText('Another Collection · ')).toBeVisible();
  await expect(radarr.getByText('Demo Collection · ')).toBeHidden();
  await radarr.getByLabel('State').selectOption('monitored');
  await radarr.getByLabel('State').selectOption('missing');
  await radarr.getByLabel('State').selectOption('all');
  await radarr.getByRole('checkbox', { name: 'Show overviews' }).uncheck();
});
