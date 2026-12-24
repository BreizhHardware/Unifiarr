import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8773';

let server: ChildProcess;

test.beforeAll(async () => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8773',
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

test('the calendar merges episodes and releases in every view', async ({ page }) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('link', { name: 'Calendar' }).click();
  await expect(page.getByText(/Chapter/).first()).toBeVisible();
  await page.getByRole('checkbox', { name: 'Show unmonitored' }).check();

  const view = page.getByRole('combobox', { name: 'View' });
  for (const value of ['week', 'agenda', 'forecast', 'day', 'month']) {
    await view.selectOption(value);
    for (const name of [/Previous/, /Next/, /^Today/]) {
      await page.getByRole('button', { name }).click();
    }
  }
  await view.selectOption('agenda');
  await view.selectOption('month');
  for (const name of ['Search missing', 'RSS sync']) {
    await page.getByRole('button', { name }).click();
    await expect(page.getByText('✓ Request sent.')).toBeVisible();
  }
  await view.selectOption('agenda');
  await expect(page.getByText(/In cinemas|Digital release/).first()).toBeVisible();
  await page.getByRole('combobox', { name: 'Instance' }).selectOption('radarr-4k');
  await expect(page.getByText(/Chapter/)).toHaveCount(0);
  await page.getByRole('link', { name: 'Radarr 4K' }).first().click();
  await expect(
    page.getByRole('heading', { name: 'Back' }).or(page.getByText('Demo Studio')),
  ).toBeVisible();

  await page.route('**/api/unified/calendar**', (route) =>
    route.fulfill({
      json: { entries: [], unavailable: [{ instanceId: 'gone', error: 'unreachable' }] },
    }),
  );
  await page.getByRole('link', { name: 'Calendar' }).click();
  await expect(page.getByText('✗ Titles missing from: gone')).toBeVisible();
  await expect(page.getByText('Nothing in this period.')).toBeVisible();

  await page.route('**/api/unified/calendar**', (route) =>
    route.fulfill({ status: 500, json: { error: 'internal' } }),
  );
  await page.getByRole('button', { name: /Next/ }).click();
  await expect(page.getByText('Something went wrong')).toBeVisible();
});
