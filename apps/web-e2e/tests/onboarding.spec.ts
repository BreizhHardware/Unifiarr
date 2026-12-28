import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8790';

let server: ChildProcess;
let data: string;

// A real installation with nothing in it, not the demonstration.
test.beforeEach(async () => {
  data = mkdtempSync(join(tmpdir(), 'unifiarr-'));
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8790',
      UNIFIARR_DATA_DIR: data,
      UNIFIARR_SETUP_CODE: 'welcome-code-for-tests',
      GOCOVERDIR: resolve('coverage/go'),
    },
  });
  await new Promise<void>((done) => {
    server.stderr!.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('"listening"')) done();
    });
  });
});

test.afterEach(async () => {
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
  rmSync(data, { recursive: true });
});

test('a new installation is welcomed until the assistant is left', async ({ page }) => {
  await page.request.post(`${url}/api/auth/setup`, {
    data: { code: 'welcome-code-for-tests', username: 'admin', password: 'correct horse battery' },
  });
  await page.goto(url);
  await expect(page.getByRole('heading', { name: 'Welcome to Unifiarr' })).toBeVisible();
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByRole('button', { name: 'Back' }).click();
  await page.getByRole('button', { name: 'Get started' }).click();
  await page.getByRole('button', { name: 'Add Sonarr' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add Sonarr' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Series');
  await dialog.getByLabel('Address').fill('http://127.0.0.1:1');
  await dialog.getByLabel('API key').fill('any-key');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('✓ Series')).toBeVisible();
  await page.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('link', { name: 'Library' }).last().click();
  await expect(page).toHaveURL(/\/library$/);
});
