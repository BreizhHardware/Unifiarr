import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8788';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8788',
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
  await page.getByRole('link', { name: 'Subtitles', exact: true }).click();
});

test.afterEach(async () => {
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
});

test('languages, profiles and providers of Bazarr are changed', async ({ page }) => {
  const dialog = page.getByRole('dialog');
  const saved = () => page.waitForResponse((r) => r.request().method() === 'POST' && r.ok());
  page.on('dialog', (confirm) => void confirm.accept());

  let done = saved();
  await page.getByRole('combobox', { name: 'Add a language' }).selectOption('de');
  await done;
  done = saved();
  await page.getByRole('button', { name: 'Remove French' }).click();
  await done;

  await page.getByRole('button', { name: 'Edit English' }).click();
  await dialog.getByRole('checkbox', { name: 'Forced' }).check();
  await dialog.getByRole('combobox', { name: 'Add a language' }).selectOption('en');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole('button', { name: 'Add a profile' }).click();
  await dialog.getByRole('textbox', { name: 'Name' }).fill('New');
  await dialog.getByRole('combobox', { name: 'Add a language' }).selectOption('en');
  await dialog.getByRole('button', { name: 'Remove English' }).click();
  await dialog.getByRole('combobox', { name: 'Add a language' }).selectOption('en');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('button', { name: 'Add a profile' }).click();
  await dialog.getByRole('button', { name: 'Close' }).click();

  done = saved();
  await page.getByRole('button', { name: 'Delete English' }).click();
  await done;
  done = saved();
  await page.getByRole('combobox', { name: 'Profile of new movies' }).selectOption('2');
  await done;

  await page.getByRole('button', { name: 'Edit OpenSubtitles.com' }).click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await page.getByRole('combobox', { name: 'Add a provider' }).selectOption('addic7ed');
  await dialog.getByRole('button', { name: 'Close' }).click();
  done = saved();
  await page.getByRole('button', { name: /^Remove opensubtitles/i }).click();
  await done;

  for (const provider of ['embeddedsubtitles', 'whisperai']) {
    await page.getByRole('combobox', { name: 'Add a provider' }).selectOption(provider);
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(dialog).toHaveCount(0);
  }
  done = saved();
  await page.getByRole('combobox', { name: 'Add a provider' }).selectOption('animetosho_net');
  await done;

  await page.route('**/api/bazarr/*/settings', (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 502, json: {} })
      : route.fallback(),
  );
  await page.getByRole('combobox', { name: 'Profile of new series' }).selectOption('2');
  await expect(page.getByRole('alert')).toBeVisible();
});
