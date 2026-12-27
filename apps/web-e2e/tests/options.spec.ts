import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8782';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8782',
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

test('options are saved, after a confirmation for the general ones', async ({ page }) => {
  await page.getByRole('link', { name: 'Media management' }).click();
  const naming = page.getByRole('region', { name: 'Naming', exact: true });
  await naming.getByRole('combobox', { name: 'Colon replacement format' }).selectOption('1');
  await naming.getByRole('button', { name: 'Save' }).click();
  await expect(naming.getByText('Saved.')).toBeVisible();
  await expect(page.getByText('Copper Valley - 1x02')).toBeVisible();
  await page
    .getByRole('region', { name: 'Naming examples' })
    .getByRole('button', { name: 'Refresh' })
    .click();
  // The demonstration never refuses anything: the answers are faked.
  await page.route('**/config/mediamanagement/1', (route) =>
    route.fulfill({ status: 400, json: [{ errorMessage: 'Bad folder' }] }),
  );
  const media = page.getByRole('region', { name: 'Media management' });
  await media.getByRole('button', { name: 'Save' }).click();
  await expect(media.getByText('✗ Bad folder')).toBeVisible();
  await page.route('**/config/mediamanagement/1', (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  await media.getByRole('button', { name: 'Save' }).click();
  await expect(media.getByText(/The request failed/)).toBeVisible();

  await page.getByRole('link', { name: 'General' }).click();
  const general = page.getByRole('region', { name: 'General' });
  page.once('dialog', (dialog) => void dialog.dismiss());
  await general.getByRole('button', { name: 'Save' }).click();
  page.once('dialog', (dialog) => void dialog.dismiss());
  await page.getByRole('button', { name: 'Reset API key' }).click();
  page.on('dialog', (dialog) => void dialog.accept());
  await general.getByRole('button', { name: 'Save' }).click();
  await expect(general.getByText('Saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Reset API key' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();

  await page.getByRole('link', { name: 'Options' }).click();
  await expect(page.getByRole('region', { name: 'Download clients' })).toBeVisible();
  await page.route('**/config/ui', (route) => route.fulfill({ status: 500, json: {} }));
  await page.getByRole('link', { name: 'Interface' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
});
