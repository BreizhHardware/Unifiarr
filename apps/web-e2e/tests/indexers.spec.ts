import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8777';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8777',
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
  await page.getByRole('link', { name: 'Indexers', exact: true }).first().click();
});

test.afterEach(async () => {
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
});

test.describe.configure({ mode: 'serial' });

test('indexers are listed, tested, changed and deleted', async ({ page }) => {
  await expect(page.getByRole('row', { name: /Demo Usenet/ })).toContainText('Failing until');
  await page.getByRole('button', { name: 'Test all' }).click();
  await expect(page.getByText('✓ The test passed.')).toBeVisible();
  await page.getByRole('button', { name: 'Sync to applications' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();

  await page.getByRole('button', { name: 'Details of Demo Indexer' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('5040 TV/HD')).toBeVisible();
  await expect(dialog.getByText(/Copper Valley/).first()).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Edit Demo Indexer' }).click();
  await expect(dialog.getByText('A fictional account is enough.')).toBeVisible();
  await expect(dialog.getByLabel('Password')).toHaveValue('********');
  await dialog.getByRole('checkbox', { name: 'Show advanced settings' }).check();
  await dialog.getByRole('spinbutton', { name: 'Minimum seeders' }).fill('2');
  await dialog.getByRole('checkbox', { name: 'Freeleech only' }).check();
  await dialog.getByRole('combobox', { name: 'Sort order' }).selectOption('Seeders');
  await dialog.getByRole('button', { name: 'Test' }).click();
  await expect(dialog.getByText('✓ The test passed.')).toBeVisible();
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Renamed');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Renamed', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Clone Renamed' }).click();
  await expect(dialog.getByLabel('Password')).toHaveValue('');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Renamed - Copy', exact: true })).toBeVisible();

  await page.getByRole('checkbox', { name: 'Select Renamed', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Select Renamed', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: 'Select Renamed', exact: true }).check();
  await page.getByRole('button', { name: 'Edit selected (1)' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Edit Renamed', exact: true }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Edit selected (1)' }).click();
  await dialog.getByRole('combobox', { name: 'Sync profile' }).selectOption('Interactive only');
  await dialog.getByRole('spinbutton', { name: 'Priority' }).fill('10');
  await dialog.getByRole('combobox', { name: 'Enabled' }).selectOption('false');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: /Renamed usenet|Renamed ○/ })).toContainText('10');

  page.on('dialog', (question) => void question.accept());
  await page.getByRole('button', { name: 'Delete Renamed - Copy' }).click();
  await expect(page.getByRole('cell', { name: 'Renamed - Copy', exact: true })).toBeHidden();
  await page.getByRole('checkbox', { name: 'Select Renamed', exact: true }).check();
  await page.getByRole('checkbox', { name: 'Select Demo Usenet' }).check();
  await page.getByRole('button', { name: 'Delete selected (2)' }).click();
  await expect(page.getByText('No indexer is configured yet.')).toBeVisible();

  // From a definition, then from a preset.
  await page.getByRole('button', { name: 'Add an indexer' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Add an indexer' }).click();
  await dialog.getByRole('textbox', { name: 'Filter by name' }).fill('newznab');
  await dialog.getByRole('combobox', { name: 'Protocol' }).selectOption('usenet');
  await dialog.getByRole('combobox', { name: 'Privacy' }).selectOption('public');
  await dialog.getByRole('button', { name: 'Use the preset Demo preset' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('button', { name: 'Add an indexer' }).click();
  await dialog.getByRole('button', { name: 'Demo definition' }).click();
  await dialog.getByRole('textbox', { name: 'Name', exact: true }).fill('Brand new');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('cell', { name: 'Brand new', exact: true })).toBeVisible();
});

test('refusals of Prowlarr are explained', async ({ page }) => {
  await page.route('**/api/v1/indexer/testall', (route) =>
    route.fulfill({
      status: 400,
      json: [{ id: 1, validationFailures: [{ errorMessage: 'No answer' }] }],
    }),
  );
  await page.getByRole('button', { name: 'Test all' }).click();
  await expect(page.getByText('✗ Failed: Demo Indexer')).toBeVisible();
  await page.route('**/api/v1/indexer/test', (route) =>
    route.fulfill({ status: 400, json: [{ errorMessage: 'Invalid API key' }] }),
  );
  await page.getByRole('button', { name: 'Edit Demo Indexer' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Test' }).click();
  await expect(page.getByText('✗ Invalid API key')).toBeVisible();
});

test('the statistics can be filtered', async ({ page }) => {
  await page.getByRole('link', { name: 'Statistics' }).click();
  await expect(page.getByRole('cell', { name: 'Demo Usenet', exact: true })).toBeVisible();
  await expect(page.getByRole('cell', { name: 'sonarr.demo.invalid' })).toBeVisible();
  await expect(page.getByRole('figure').filter({ hasText: 'Failure rate' })).toContainText('%');
  await page.getByRole('combobox', { name: 'Period' }).selectOption('7');
  await page.getByRole('combobox', { name: 'Protocol' }).selectOption('torrent');
  await expect(page.getByRole('cell', { name: 'Demo Usenet', exact: true })).toBeHidden();
  await page.getByRole('combobox', { name: 'Indexer' }).selectOption('Demo Usenet');
  await expect(page.getByText('Nothing to show.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Tag' }).selectOption({ index: 1 });
});

test('releases are searched and downloaded, and the history is kept', async ({ page }) => {
  await page.getByRole('link', { name: 'Search', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search for' }).fill('demo');
  await page.getByRole('combobox', { name: 'Type' }).selectOption('tvsearch');
  await page.getByRole('listbox', { name: 'Indexers' }).selectOption('All torrent indexers');
  await page.getByRole('listbox', { name: 'Categories' }).selectOption('TV/HD');
  await page.locator('form').getByRole('button', { name: 'Search' }).click();
  const saved = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Save the file of Demo.Release.1080p.WEB-DL' }).click();
  expect((await saved).suggestedFilename()).toBe('Demo.Release.1080p.WEB-DL.torrent');
  await page.getByRole('button', { name: 'Download Demo.Release.1080p.WEB-DL' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select Demo.Release.480p.HDTV' }).check();
  await page.getByRole('button', { name: 'Download selected (1)' }).click();
  await expect(page.getByRole('button', { name: 'Download selected (0)' })).toBeVisible();
  await page.route('**/api/v1/search', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 500, json: { message: 'No download client' } })
      : route.fallback(),
  );
  await page.getByRole('button', { name: 'Download Unrecognised.Release' }).click();
  await expect(page.getByText('No download client')).toBeVisible();

  await page.getByRole('link', { name: 'History' }).click();
  await expect(page.getByText('Page 1 of 2')).toBeVisible();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Page 2 of 2')).toBeVisible();
  await page.getByRole('combobox', { name: 'Event' }).selectOption('Grabbed');
  await page.getByRole('combobox', { name: 'Outcome' }).selectOption('true');
  await page.getByRole('combobox', { name: 'Indexer' }).selectOption('Demo Usenet');
  await page.getByText('Demo.Release.1080p.WEB-DL').first().click();
  await expect(page.getByText('grabTitle').first()).toBeVisible();
  await page.getByRole('combobox', { name: 'Event' }).selectOption('Query');
  await page.getByRole('combobox', { name: 'Indexer' }).selectOption({ index: 0 });
  await page.getByRole('link', { name: 'Search again for Copper Valley' }).first().click();
  await expect(page.getByRole('textbox', { name: 'Search for' })).toHaveValue('Copper Valley');
  await expect(page.getByRole('button', { name: /^Download Demo.Release.1080p/ })).toBeVisible();

  await page.getByRole('link', { name: 'History' }).click();
  page.once('dialog', (question) => void question.dismiss());
  await page.getByRole('button', { name: 'Clear the history' }).click();
  page.once('dialog', (question) => void question.accept());
  await page.getByRole('button', { name: 'Clear the history' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();
});
