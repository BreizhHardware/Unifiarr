import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8776';

let server: ChildProcess;

// Each test starts from the initial queue of the demonstration.
test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8776',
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
  await page.getByRole('link', { name: /^Activity/ }).click();
});

test.afterEach(async () => {
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
});

test.describe.configure({ mode: 'serial' });

test('the queue shows the downloads and removes them', async ({ page }) => {
  await expect(page.getByRole('link', { name: /Activity \(8\)/ })).toBeVisible();
  await expect(page.getByRole('img', { name: 'The queue has warnings' }).first()).toBeVisible();
  await expect(page.getByRole('row', { name: /The Lighthouse Ledger · 1x01/ })).toBeVisible();
  await expect(page.getByText('⚠ Import blocked')).toBeVisible();
  await page.getByText('Columns', { exact: true }).click();
  await page.getByRole('checkbox', { name: 'Indexer' }).check();
  await expect(page.getByRole('cell', { name: 'Demo Indexer' }).first()).toBeVisible();

  await page.getByRole('button', { name: /^Download Copper Valley/ }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();

  await page.getByRole('button', { name: /^Remove The Lighthouse Ledger/ }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('combobox', { name: 'Removal method' })).toHaveValue('ignore');
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByRole('row', { name: /The Lighthouse Ledger/ })).toBeHidden();

  await page.getByRole('checkbox', { name: /^Select Orbit of Sparrows/ }).check();
  await page.getByRole('checkbox', { name: /^Select Copper Valley/ }).check();
  await page.getByRole('button', { name: 'Remove selected (2)' }).click();
  await dialog.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(page.getByText('The queue is empty.')).toBeVisible();

  await page.getByRole('combobox', { name: 'Instance' }).selectOption('radarr');
  await expect(page.getByRole('row', { name: /Paper Comet \(2018\)/ })).toBeVisible();
  await page.getByRole('combobox', { name: 'Status' }).selectOption('delay');
  await expect(page.getByRole('row', { name: /Seven Winters of Salt/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Paper Comet/ })).toBeHidden();
});

test('the queue is sorted, filtered and paged, with any API version', async ({ page }) => {
  for (const column of ['Size', 'Protocol', 'Download client']) {
    await page.getByText('Columns', { exact: true }).click();
    await page.getByRole('checkbox', { name: column }).check();
    await page.getByText('Columns', { exact: true }).click();
  }
  await expect(page.getByRole('cell', { name: 'Demo client' }).first()).toBeVisible();
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('size');
  await page.getByRole('combobox', { name: 'Order' }).selectOption('descending');
  await page.getByRole('combobox', { name: 'Protocol' }).selectOption('torrent');
  await page.getByRole('checkbox', { name: 'Show unknown items' }).uncheck();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();

  const box = page.getByRole('checkbox', { name: /^Select Copper Valley/ });
  await box.check();
  await box.uncheck();
  await box.check();
  await page.getByRole('button', { name: 'Download selected (1)' }).click();
  await page.getByRole('checkbox', { name: /^Select Orbit of Sparrows/ }).check();
  await page.route('**/queue/grab/bulk', (route) => route.fulfill({ json: {} }));
  await box.check();
  await page.route('**/api/instances/sonarr/api/v3/queue?*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    const held = { ...body.records[0], id: 9, status: 'delay', trackedDownloadStatus: 'error' };
    await route.fulfill({ json: { totalRecords: 45, records: [held, { ...held, id: 10 }] } });
  });
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('added');
  await expect(page.getByText('Page 1 of 3')).toBeVisible();
  for (const row of await page.getByRole('row', { name: /✗/ }).all()) {
    await row.getByRole('checkbox').check();
  }
  await page.getByRole('button', { name: 'Download selected (2)' }).click();
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Page 2 of 3')).toBeVisible();

  // Sonarr v5, and the columns chosen before are kept.
  await page.route('**/api/unified/health', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.instances[0].apiVersion = 'v5';
    await route.fulfill({ json: body });
  });
  await page.route('**/api/instances/sonarr/api/v5/**', (route) =>
    route.fulfill({ json: { totalRecords: 0, records: [] } }),
  );
  await page.getByRole('link', { name: 'System status' }).click();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await page.getByRole('link', { name: /^Activity/ }).click();
  await expect(page.getByText('The queue is empty.')).toBeVisible();
});

test('the history of the instances and of the titles can mark releases as failed', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(page.getByRole('cell', { name: '✓ Imported' }).first()).toBeVisible();
  await page.getByText('Details').first().click();
  await expect(page.getByText('Demo Indexer').first()).toBeVisible();

  page.once('dialog', (dialog) => dialog.dismiss());
  await page.getByRole('button', { name: /^Mark The Lighthouse Ledger/ }).click();
  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: /^Mark The Lighthouse Ledger/ }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();
  await page.getByRole('combobox', { name: 'Event' }).selectOption({ label: 'Download failed' });
  await expect(page.getByRole('row', { name: /The Lighthouse Ledger/ })).toBeVisible();

  await page.getByRole('link', { name: 'Library' }).click();
  await page.getByRole('listitem', { name: 'Copper Valley' }).click({ position: { x: 20, y: 20 } });
  const dialog = page.getByRole('dialog');
  await page.getByText(/Season 1 · 5 of 5 episodes/).click();
  for (const name of ['History', 'History of season 1', 'History of episode 1']) {
    await page.getByRole('button', { name, exact: true }).last().click();
    await expect(dialog.getByRole('cell', { name: '✓ Imported' })).toBeVisible();
    await dialog.getByRole('button', { name: 'Close' }).click();
  }
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await dialog.getByRole('button', { name: /^Mark/ }).click();
  await expect(dialog.getByText('✓ Request sent.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('link', { name: 'Back to the library' }).click();
  await page.getByRole('link', { name: 'Seven Winters of Salt' }).click();
  await page.getByRole('button', { name: 'History', exact: true }).click();
  await expect(dialog.getByRole('cell', { name: '✓ Imported' })).toBeVisible();

  await dialog.getByRole('button', { name: 'Close' }).click();

  // Radarr, then Sonarr v5.
  await page.getByRole('link', { name: /^Activity/ }).click();
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await page.getByRole('combobox', { name: 'Instance' }).selectOption('radarr');
  await expect(page.getByRole('row', { name: /Paper Comet/ }).first()).toBeVisible();
  await page.route('**/api/unified/health', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.instances[0].apiVersion = 'v5';
    await route.fulfill({ json: body });
  });
  await page.route('**/api/instances/sonarr/api/v5/**', (route) =>
    route.fulfill({ json: { totalRecords: 0, records: [] } }),
  );
  await page.getByRole('link', { name: 'System status' }).click();
  await page.getByRole('button', { name: 'Refresh' }).click();
  await page.getByRole('link', { name: /^Activity/ }).click();
  await page.getByRole('link', { name: 'History', exact: true }).click();
  await expect(page.getByText('Nothing has happened yet.')).toBeVisible();
});

test('releases are removed from the blocklist', async ({ page }) => {
  await page.getByRole('link', { name: 'Blocklist' }).click();
  await expect(page.getByRole('row', { name: /The Lighthouse Ledger/ })).toBeVisible();
  await page.getByRole('combobox', { name: 'Sort by' }).selectOption('sourceTitle');
  await page.getByRole('combobox', { name: 'Protocol' }).selectOption('torrent');

  page.on('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: /^Remove The Lighthouse Ledger/ }).click();
  await expect(page.getByRole('row', { name: /The Lighthouse Ledger/ })).toBeHidden();
  await page.getByRole('button', { name: 'Clear the blocklist' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();

  const box = page.getByRole('checkbox', { name: /^Select Orbit of Sparrows/ });
  await box.check();
  await box.uncheck();
  await box.check();
  await page.getByRole('button', { name: 'Remove selected (1)' }).click();
  await expect(page.getByText('The blocklist is empty.')).toBeVisible();

  await page.route('**/api/instances/radarr/api/v3/blocklist?*', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    await route.fulfill({ json: { ...body, totalRecords: 45 } });
  });
  await page.getByRole('combobox', { name: 'Instance' }).selectOption('radarr');
  await page.getByRole('button', { name: 'Next' }).click();
  await expect(page.getByText('Page 2 of 3')).toBeVisible();
});

test('files are listed, corrected and imported by hand', async ({ page }) => {
  // From a download the application could not import.
  await page.getByRole('button', { name: /^Import Orbit of Sparrows/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('checkbox', { name: 'Select Demo.Release.mkv' }).check();
  await dialog.getByRole('button', { name: 'Import selected' }).click();
  await expect(dialog.getByText('✓ Request sent.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('link', { name: 'Manual import' }).click();
  await page.getByRole('button', { name: 'Browse' }).click();
  await page.getByRole('button', { name: 'demo' }).click();
  await page.getByRole('button', { name: 'Add to favourites' }).click();
  await page.getByRole('button', { name: 'Scan and import' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();
  await page.getByRole('button', { name: 'Remove from favourites' }).click();
  await page.getByRole('button', { name: 'Add to favourites' }).click();
  await page.getByRole('textbox', { name: 'Folder path' }).fill('/other');
  await page.getByRole('button', { name: '★ /demo/' }).click();
  await page.getByRole('button', { name: 'List files' }).click();
  await expect(page.getByText('⚠ Unknown title (demonstration)')).toBeVisible();

  await page.getByRole('checkbox', { name: 'Select all' }).check();
  await page.getByRole('button', { name: 'Import selected' }).click();
  await expect(page.getByText('Choose whether to move or copy')).toBeVisible();
  await page.getByRole('combobox', { name: 'Import mode' }).selectOption('move');
  await page.getByRole('button', { name: 'Import selected' }).click();
  await expect(page.getByText('Choose the series of Unknown.mkv')).toBeVisible();

  await page.getByRole('button', { name: 'Edit Unknown.mkv' }).click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Edit Unknown.mkv' }).click();
  await page
    .getByRole('combobox', { name: 'Series', exact: true })
    .selectOption({ label: 'Copper Valley (2020)' });
  await page.getByRole('combobox', { name: 'Season' }).selectOption('1');
  await page.getByRole('checkbox', { name: /^1x02/ }).check();
  await page.getByRole('combobox', { name: 'Quality' }).selectOption({ label: 'Bluray-1080p' });
  await page.getByRole('listbox', { name: 'Languages' }).selectOption(['French']);
  await page.getByRole('listbox', { name: 'Indexer flags' }).selectOption(['Freeleech']);
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('⚠ Unknown title (demonstration)')).toBeHidden();
  await page.getByRole('button', { name: 'Import selected' }).click();
  await expect(page.getByText('✓ Request sent.').last()).toBeVisible();
  // Editing it again starts from what was chosen.
  await page.getByRole('button', { name: 'Edit Unknown.mkv' }).click();
  await expect(page.getByRole('checkbox', { name: /^1x02/ })).toBeChecked();
  await expect(page.getByRole('listbox', { name: 'Indexer flags' })).toHaveValues(['1']);
  await page.getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('textbox', { name: 'Release' }).fill('Copper Valley S01E01');
  await page.getByRole('button', { name: 'Parse' }).click();
  await expect(page.getByText('WEBDL-1080p').last()).toBeVisible();
  await page.getByRole('textbox', { name: 'Release' }).fill('junk');
  await page.getByRole('button', { name: 'Parse' }).click();
  await expect(page.getByText('Nothing was recognised in this title.')).toBeVisible();

  // Radarr, a file already in the library, and failures.
  await page.getByRole('combobox', { name: 'Instance' }).selectOption('radarr');
  await page.getByRole('textbox', { name: 'Folder path' }).fill('/demo/');
  await page.route('**/api/instances/radarr/api/v3/manualimport?*', async (route) => {
    const response = await route.fetch();
    const [known] = await response.json();
    await route.fulfill({ json: [{ ...known, movieFileId: 100 }] });
  });
  await page.getByRole('button', { name: 'List files' }).click();
  await page.getByRole('checkbox', { name: 'Select Demo.Release.mkv' }).check();
  await page.getByRole('combobox', { name: 'Import mode' }).selectOption('copy');
  await page.getByRole('button', { name: 'Import selected' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();
  await page.getByRole('button', { name: 'Edit Demo.Release.mkv' }).click();
  await page.route('**/api/instances/radarr/api/v3/manualimport', (route) =>
    route.fulfill({ status: 502, json: { error: 'upstream_failed' } }),
  );
  await page.getByRole('button', { name: 'Apply' }).click();
  await expect(page.getByText('✗ The request failed.')).toBeVisible();
  await page.route('**/moviefile/bulk', (route) =>
    route.fulfill({ status: 502, json: { error: 'upstream_failed' } }),
  );
  await page.getByRole('checkbox', { name: 'Select Demo.Release.mkv' }).check();
  await page.getByRole('button', { name: 'Import selected' }).click();
  await expect(page.getByText('✗ The request failed.')).toBeVisible();
  await page.getByRole('checkbox', { name: 'Select Demo.Release.mkv' }).uncheck();
});
