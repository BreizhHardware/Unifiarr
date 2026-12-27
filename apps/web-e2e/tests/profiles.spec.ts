import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import type { Page } from '@playwright/test';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8783';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8783',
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

const dialog = (page: Page) => page.getByRole('dialog').last();
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole('link', { name, exact: true }).click();

test('quality profiles and definitions are edited', async ({ page }) => {
  await tab(page, 'Quality profiles');
  await page
    .getByRole('button', { name: /^Edit / })
    .first()
    .click();
  await dialog(page).getByRole('checkbox', { name: 'Upgrades allowed' }).click();
  await dialog(page).getByRole('combobox', { name: 'Upgrade until' }).selectOption('3');
  await dialog(page).getByRole('spinbutton', { name: 'Demo format' }).fill('20');
  await dialog(page)
    .getByRole('spinbutton', { name: 'Minimum custom format score', exact: true })
    .fill('1');
  await dialog(page).getByRole('checkbox', { name: 'SDTV' }).check();
  await dialog(page)
    .getByRole('button', { name: /^Move .* up$/ })
    .first()
    .click();
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await button(page, 'Add').click();
  await dialog(page).getByRole('textbox', { name: 'Name' }).fill('New profile');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('New profile')).toBeVisible();
  page.once('dialog', (confirm) => void confirm.dismiss());
  await button(page, 'Delete New profile').click();
  page.once('dialog', (confirm) => void confirm.accept());
  await button(page, 'Delete New profile').click();
  await expect(page.getByText('New profile')).toHaveCount(0);
  await page
    .getByRole('button', { name: /^Clone / })
    .first()
    .click();
  await page.route('**/qualityprofile', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 400, json: [{ errorMessage: 'Name taken' }] })
      : route.continue(),
  );
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page).getByText('Name taken')).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Close' }).click();

  // Radarr also has a language to choose.
  await page.getByRole('combobox', { name: 'Instance' }).selectOption('radarr');
  await page
    .getByRole('button', { name: /^Edit / })
    .first()
    .click();
  await dialog(page).getByRole('combobox', { name: 'Language' }).selectOption('2');
  await dialog(page).getByRole('button', { name: 'Close' }).click();

  await tab(page, 'Quality definitions');
  await page.getByRole('spinbutton', { name: 'SDTV Maximum size' }).fill('90');
  await button(page, 'Save').click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();
  page.once('dialog', (confirm) => void confirm.dismiss());
  await button(page, 'Reset').click();
  page.once('dialog', (confirm) => void confirm.accept());
  const reset = page.waitForResponse((response) => response.url().endsWith('/qualitydefinition'));
  await button(page, 'Reset').click();
  await reset;
});

test('rules are edited, shared and deleted', async ({ page }) => {
  await tab(page, 'Auto tagging');
  await button(page, 'Edit Demo rule').click();
  await dialog(page).getByRole('textbox', { name: 'Name' }).fill('Renamed');
  await dialog(page).getByRole('checkbox', { name: 'Remove tags automatically' }).click();
  await dialog(page).getByRole('listbox', { name: 'Tags' }).selectOption({ index: 0 });
  await dialog(page).getByRole('button', { name: 'Edit Title' }).click();
  await dialog(page).getByRole('button', { name: 'Apply' }).click();
  await dialog(page).getByRole('combobox', { name: 'Add condition' }).selectOption('0');
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await dialog(page).getByRole('button', { name: 'Remove Title' }).click();
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Renamed')).toBeVisible();

  await tab(page, 'Custom formats');
  await button(page, 'Export Demo format').click();
  await dialog(page).getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('textbox', { name: 'Name' }).first().fill('Imported');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Imported')).toBeVisible();
  await button(page, 'Clone Imported').click();
  await page.route('**/customformat', (route) => route.fulfill({ status: 400, json: [] }));
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page).getByText(/The request failed/)).toBeVisible();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await page.unroute('**/customformat');
  await button(page, 'Add').click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  await button(page, 'Import').click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  // The applications write the values as a list, the guides by name.
  await button(page, 'Import').click();
  const field = { name: 'value', value: 'other' };
  const shared = { name: 'Listed', implementation: 'ReleaseTitleSpecification', fields: [field] };
  await dialog(page)
    .getByRole('textbox', { name: 'JSON' })
    .fill(JSON.stringify({ name: 'Listed', specifications: [shared] }));
  await dialog(page).getByRole('button', { name: 'Import' }).click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
  page.once('dialog', (confirm) => void confirm.dismiss());
  await button(page, 'Delete Imported').click();
  page.once('dialog', (confirm) => void confirm.accept());
  await button(page, 'Delete Imported').click();
  await expect(page.getByText('Imported')).toHaveCount(0);
});

test('the plain lists are edited', async ({ page }) => {
  await tab(page, 'Delay profiles');
  await page.getByRole('button', { name: /^Move .* up$/ }).click();
  await page
    .getByRole('button', { name: /^Edit / })
    .first()
    .click();
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await tab(page, 'Release profiles');
  await button(page, 'Add').click();
  await dialog(page).getByRole('textbox', { name: 'Must contain' }).fill('one, two');
  await page.route('**/releaseprofile', (route) =>
    route.fulfill({ status: 400, json: [{ errorMessage: 'Refused' }] }),
  );
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(dialog(page).getByText('Refused')).toBeVisible();
  await page.unroute('**/releaseprofile');
  await dialog(page).getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('one, two')).toBeVisible();

  await tab(page, 'Remote path mappings');
  await expect(page.getByText('client.demo.invalid')).toBeVisible();
  page.once('dialog', (confirm) => void confirm.dismiss());
  await page.getByRole('button', { name: /^Delete / }).click();
  page.once('dialog', (confirm) => void confirm.accept());
  await page.getByRole('button', { name: /^Delete / }).click();
  await expect(page.getByText('Nothing is configured yet.')).toBeVisible();
  await button(page, 'Add').click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();

  await tab(page, 'List exclusions');
  await expect(page.getByText('Excluded show')).toBeVisible();
  await page.getByRole('combobox', { name: 'Instance' }).selectOption('radarr');
  await expect(page.getByText('Excluded movie')).toBeVisible();

  await tab(page, 'Sync profiles');
  await expect(page.getByText('Standard')).toBeVisible();

  await tab(page, 'Metadata');
  await expect(page.getByRole('cell', { name: 'Demo metadata', exact: true })).toBeVisible();
  await expect(button(page, 'Add')).toHaveCount(0);

  await page.route('**/api/v3/qualitydefinition', (route) => route.fulfill({ status: 500 }));
  await tab(page, 'Quality definitions');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.route('**/api/v3/qualityprofile', (route) => route.fulfill({ status: 500 }));
  await tab(page, 'Quality profiles');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.route('**/api/v3/customformat', (route) => route.fulfill({ status: 500 }));
  await tab(page, 'Custom formats');
  await expect(page.getByRole('alert')).toBeVisible();
});

test('selections, languages and Prowlarr indexers', async ({ page }) => {
  page.on('dialog', (confirm) => void confirm.accept());
  await tab(page, 'Custom formats');
  const select = () =>
    page
      .getByRole('checkbox', { name: /^Select / })
      .first()
      .check();
  await select();
  await page
    .getByRole('checkbox', { name: /^Select / })
    .first()
    .uncheck();
  await select();
  await button(page, 'Include when renaming').click();
  await expect(button(page, 'Delete selected')).toHaveCount(0);
  await select();
  await button(page, 'Delete selected').click();

  await tab(page, 'List exclusions');
  await select();
  await page
    .getByRole('checkbox', { name: /^Select / })
    .first()
    .uncheck();
  await select();
  await button(page, 'Delete selected').click();

  await tab(page, 'Release profiles');
  await page
    .getByRole('button', { name: /^Clone / })
    .first()
    .click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();

  await page.route('**/config/ui', (route) => route.fulfill({ json: { id: 1, uiLanguage: 1 } }));
  await tab(page, 'Interface');
  await expect(page.getByRole('combobox', { name: 'UI language' })).toContainText('English');

  await page.route('**/api/v3/indexer', (route) =>
    route.fulfill({ json: [{ id: 1, name: 'Feed (Prowlarr)', fields: [] }] }),
  );
  await page
    .getByRole('navigation', { name: 'Settings' })
    .getByRole('link', { name: 'Indexers' })
    .click();
  await expect(page.getByText('synced by Prowlarr')).toBeVisible();
});

test('clones a condition', async ({ page }) => {
  await tab(page, 'Auto tagging');
  await page
    .getByRole('button', { name: /^Edit / })
    .first()
    .click();
  await dialog(page).getByRole('button', { name: 'Clone Title' }).click();
  await dialog(page).getByRole('button', { name: 'Apply' }).click();
  await dialog(page).getByRole('button', { name: 'Close' }).click();
});

// Apart: loading another address would lose what the previous test covered.
test('tests everything again from a warning', async ({ page }) => {
  await page.route('**/api/unified/health', async (route) => {
    const response = await route.fetch();
    const health = (await response.json()) as { instances: { issues: unknown[] }[] };
    for (const instance of health.instances) {
      instance.issues = ['IndexerStatusCheck', 'DownloadClientStatusCheck'].map((source) => ({
        source,
        type: 'warning',
        message: source,
      }));
    }
    await route.fulfill({ response, json: health });
  });
  await page.goto(`${url}/system/status`);
  await page
    .getByRole('button', { name: /Details/ })
    .first()
    .click();
  await button(page, 'Test all indexers').click();
  await button(page, 'Test all download clients').click();
});

// The demonstration has no Sonarr v5: one is faked.
test('release profiles of Sonarr v5 have more fields', async ({ page }) => {
  await page.route('**/api/unified/health', async (route) => {
    const response = await route.fetch();
    const health = (await response.json()) as { instances: { apiVersion: string }[] };
    health.instances[0]!.apiVersion = 'v5';
    await route.fulfill({ response, json: health });
  });
  await page.route('**/api/v5/releaseprofile', (route) => route.fulfill({ json: [] }));
  await page.goto(`${url}/settings/releases`);
  await button(page, 'Add').click();
  await expect(dialog(page).getByRole('spinbutton', { name: /Air date grace/ })).toBeVisible();
});
