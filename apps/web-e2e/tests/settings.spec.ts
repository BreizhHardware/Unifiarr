import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8779';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8779',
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

test('providers are added, tested, changed and deleted', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  const dialog = page.getByRole('dialog');
  await expect(page.getByRole('heading', { name: 'Root folders' })).toBeVisible();
  await page.getByRole('link', { name: 'Download clients' }).click();
  await page.getByRole('button', { name: 'Test all' }).click();
  await expect(page.getByText('✓ The test passed.')).toBeVisible();

  await page.getByRole('button', { name: 'Add' }).click();
  await dialog.getByRole('button', { name: 'Sabnzbd' }).click();
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Second client');
  await dialog.getByRole('button', { name: 'Test' }).click();
  await expect(dialog.getByText('✓ The test passed.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Second client', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Clone Second client' }).click();
  await expect(dialog.getByLabel('Password')).toHaveValue('');
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('checkbox', { name: /Second client/ }).check();
  await page.getByRole('button', { name: 'Edit selected (1)' }).click();
  await dialog.getByRole('combobox', { name: 'Enabled' }).selectOption('false');
  await dialog.getByRole('spinbutton').fill('5');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Delete Second client' }).click();
  await expect(page.getByRole('cell', { name: 'Second client', exact: true })).toHaveCount(0);
  await page.getByRole('checkbox', { name: /Demo client/ }).check();
  await page.getByRole('button', { name: 'Delete selected (1)' }).click();
  await expect(page.getByText('Nothing is configured yet.')).toBeVisible();
});

test('the other sections and the tags', async ({ page }) => {
  page.on('dialog', (dialog) => void dialog.accept());
  const dialog = page.getByRole('dialog');
  await page.getByRole('link', { name: 'Import lists' }).click();
  await page.getByRole('button', { name: 'Edit Demo list' }).click();
  await dialog
    .getByRole('combobox', { name: 'Quality profile' })
    .selectOption({ label: 'HD-1080p' });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('link', { name: 'Connections' }).click();
  await expect(page.getByRole('row', { name: /Demo webhook/ })).toContainText('On grab');
  await page.getByRole('link', { name: 'Applications' }).click();
  await expect(page.getByRole('row', { name: /Demo Sonarr/ })).toContainText('fullSync');

  await page.getByRole('link', { name: 'Tags' }).click();
  await page.getByRole('textbox', { name: 'Tag name' }).fill('fresh');
  await page.getByRole('button', { name: 'Add' }).click();
  await expect(page.getByRole('listitem').filter({ hasText: 'fresh' })).toBeVisible();
  await page.getByRole('button', { name: 'Delete fresh' }).click();
  await expect(page.getByRole('button', { name: 'Delete fresh' })).toHaveCount(0);
});

test('refusals are explained, and presets can be chosen', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  await page.getByRole('link', { name: 'Download clients' }).click();
  await expect(page.getByRole('row', { name: /Demo client/ })).toContainText('favourite');

  // The demonstration never refuses anything: the answers are faked.
  await page.route('**/downloadclient/testall', (route) =>
    route.fulfill({
      status: 400,
      json: [{ id: 1, validationFailures: [{ errorMessage: 'No route' }] }],
    }),
  );
  await page.getByRole('button', { name: 'Test all' }).click();
  await expect(page.getByText(/✗.*Demo client/)).toBeVisible();
  await page.unroute('**/downloadclient/testall');
  await page.route('**/downloadclient/testall', (route) =>
    route.fulfill({ status: 500, json: {} }),
  );
  await page.getByRole('button', { name: 'Test all' }).click();
  await expect(page.getByText('✗ The request failed.', { exact: false })).toBeVisible();

  await page.route('**/downloadclient/test', (route) =>
    route.fulfill({ status: 400, json: [{ errorMessage: 'Wrong password' }] }),
  );
  await page.getByRole('button', { name: 'Edit Demo client' }).click();
  await dialog.getByRole('checkbox', { name: 'Show advanced settings' }).check();
  await dialog.getByRole('button', { name: 'Test' }).click();
  await expect(dialog.getByText('✗ Wrong password')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Add' }).click();
  await dialog.getByRole('button', { name: /Demo preset/ }).click();
  await expect(dialog.getByRole('textbox', { name: 'Name', exact: true })).toHaveValue(
    'Demo preset',
  );
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Add' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('checkbox', { name: /Demo client/ }).check();
  await page.getByRole('button', { name: 'Edit selected (1)' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  // Gone from the page, not only closed.
  await expect(page.locator('dialog')).toHaveCount(0);
});
