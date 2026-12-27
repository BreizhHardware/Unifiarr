import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8781';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8781',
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
  await page.getByRole('link', { name: 'System status' }).first().click();
});

test.afterEach(async () => {
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
});

test.describe.configure({ mode: 'serial' });

test('tasks, backups, updates, events and log files', async ({ page }) => {
  await page.getByRole('button', { name: 'Details' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('/demo');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  await page.getByRole('link', { name: 'Tasks' }).click();
  await page.getByRole('button', { name: 'Run Refresh monitored downloads' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();

  await page.getByRole('link', { name: 'Backups' }).click();
  await page.getByRole('button', { name: 'Back up now' }).click();
  page.once('dialog', (dialog) => void dialog.dismiss());
  await page.getByRole('button', { name: 'Restore demo_backup.zip' }).click();
  page.once('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Delete demo_backup.zip' }).click();
  page.on('dialog', (dialog) => void dialog.accept());
  await page.getByRole('button', { name: 'Restore demo_backup.zip' }).click();
  const file = { name: 'mine.zip', mimeType: 'application/zip', buffer: Buffer.from('x') };
  await page.getByLabel('Restore a backup file').setInputFiles(file);
  await expect(page.getByText(/Restore started/)).toBeVisible();
  // The demonstration never refuses anything: the answer is faked.
  await page.route('**/restore/upload', (route) => route.fulfill({ status: 500, json: {} }));
  await page.getByLabel('Restore a backup file').setInputFiles(file);
  await expect(page.getByText(/The request failed/)).toBeVisible();

  await page.getByRole('link', { name: 'Updates' }).click();
  await expect(page.getByText('New: A fictional feature')).toBeVisible();
  await page.getByRole('button', { name: 'Install' }).click();

  await page.getByRole('link', { name: 'Events' }).click();
  await page.getByRole('combobox', { name: 'Level' }).selectOption('error');
  await expect(page.getByRole('row')).toHaveCount(2);
  await page.getByRole('button', { name: 'Refresh' }).click();
  await page.getByRole('button', { name: 'Clear events' }).click();

  await page.getByRole('link', { name: 'Log files' }).click();
  await page.getByRole('button', { name: 'View demo.txt' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('A fictional log line.');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await page.route('**/log/file/demo.txt', (route) => route.fulfill({ status: 500 }));
  await page.getByRole('button', { name: 'View demo.txt' }).first().click();
  await expect(page.getByRole('dialog')).toContainText('Something went wrong');
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Delete log files' }).first().click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();
});
