import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8786';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8786',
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

test('the cleanup is turned on, run dry, and spares a hearted movie', async ({ page }) => {
  await page.goto(`${url}/cleanup`);
  await page.getByLabel('Enable the cleanup').check();
  await page.getByLabel('Radarr', { exact: true }).check();
  await page.getByLabel('Sonarr', { exact: true }).check();
  await page.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Run the dry run' }).click();
  const dryRun = page.getByRole('region', { name: 'Dry run' });
  await expect(dryRun.getByRole('link', { name: 'Copper Valley' })).toBeVisible();
  await dryRun.getByRole('link', { name: 'Paper Comet' }).click();

  const heart = page.getByRole('button', { name: /Add to favourites/ });
  await heart.click();
  await expect(page.getByRole('button', { name: /♥ Favourite/ })).toBeVisible();
  await page.getByRole('link', { name: 'Cleanup' }).click();
  await page.getByRole('button', { name: 'Run the dry run' }).click();
  await expect(dryRun.getByRole('link', { name: 'Copper Valley' })).toBeVisible();
  await expect(dryRun.getByRole('link', { name: 'Paper Comet' })).toHaveCount(0);
});

test('a series can be hearted', async ({ page }) => {
  await page.goto(`${url}/series/sonarr/1`);
  await page.getByRole('button', { name: /Add to favourites/ }).click();
  await page.getByRole('button', { name: /♥ Favourite/ }).click();
  await expect(page.getByRole('button', { name: /Add to favourites/ })).toBeVisible();
});

test('a failure to read the rules is told', async ({ page }) => {
  await page.route('**/api/cleanup/rules', (route) => route.fulfill({ status: 502, json: {} }));
  await page.goto(`${url}/cleanup`);
  await expect(page.getByRole('alert')).toBeVisible();
});

test('a dry run says why nothing is judged', async ({ page }) => {
  await page.route('**/api/cleanup/preview', (route) =>
    route.fulfill({ status: 409, json: { error: 'history_empty' } }),
  );
  await page.request.put(`${url}/api/cleanup/rules`, { data: { enabled: true } });
  await page.goto(`${url}/cleanup`);
  await page.getByRole('button', { name: 'Run the dry run' }).click();
  await expect(page.getByText(/Nothing was ever played/)).toBeVisible();
});

test('a chosen candidate is deleted once confirmed, and logged', async ({ page }) => {
  await page.request.put(`${url}/api/cleanup/rules`, {
    data: { enabled: true, instances: ['sonarr'] },
  });
  await page.goto(`${url}/cleanup`);
  await page.getByRole('button', { name: 'Run the dry run' }).click();
  const orbit = page.getByRole('checkbox', { name: /Select Orbit of Sparrows/ });
  await orbit.check();
  await orbit.uncheck();
  await orbit.check();
  await page.request.delete(`${url}/api/instances/sonarr/api/v3/queue/2`);
  page.on('dialog', (confirm) => void confirm.accept());
  const remove = page.getByRole('button', { name: 'Delete selected (1)' });
  await page.route('**/api/cleanup/delete', (route) => route.fulfill({ status: 502, json: {} }), {
    times: 1,
  });
  await remove.click();
  await expect(page.getByRole('alert')).toBeVisible();
  await remove.click();
  await expect(page.getByText('1 of 1 deleted.')).toBeVisible();
  await expect(page.getByRole('cell', { name: '✓ Deleted' })).toBeVisible();
});

test('the automatic mode lists what waits, and keeps what is asked', async ({ page }) => {
  await page.request.put(`${url}/api/cleanup/rules`, {
    data: { enabled: true, instances: ['radarr', 'sonarr'] },
  });
  await page.goto(`${url}/cleanup`);
  page.on('dialog', (confirm) => void confirm.accept());
  await page.getByLabel('Delete without asking').check();
  await page.getByRole('button', { name: 'Save' }).click();
  const waiting = page.getByRole('region', { name: 'Waiting to be deleted' });
  await waiting.getByRole('button', { name: 'Check now' }).click();
  await waiting
    .getByRole('button', { name: /^Keep ·/ })
    .first()
    .click();
  await expect(waiting.getByText('Kept by you')).toBeVisible();
  await waiting.getByRole('button', { name: /^Allow again ·/ }).click();
  await expect(waiting.getByText('Kept by you')).toHaveCount(0);

  // Refusals, and a pass once turned off.
  const pending = `${url}/api/cleanup/pending`;
  const unknown = await page.request.put(pending, { data: { instanceId: 'radarr', id: 999 } });
  expect(unknown.status()).toBe(404);
  expect((await page.request.put(pending, { data: 'nonsense' })).status()).toBe(400);
  await page.request.put(`${url}/api/cleanup/rules`, { data: { enabled: false } });
  expect((await page.request.post(`${url}/api/cleanup/run`, { data: {} })).status()).toBe(204);

  const api = `${url}/api`;
  expect((await page.request.get(`${api}/cleanup/preview`)).status()).toBe(409);
  expect((await page.request.post(`${api}/cleanup/delete`, { data: {} })).status()).toBe(400);
  expect(
    (await page.request.put(`${api}/cleanup/rules`, { data: { graceDays: 0 } })).status(),
  ).toBe(400);
  expect((await page.request.put(`${api}/favourites/book/1`)).status()).toBe(404);
});

test('a deletion also concerns the requests of Seerr', async ({ page }) => {
  await page.request.put(`${url}/api/cleanup/rules`, {
    data: { enabled: true, instances: ['radarr'], unwatchedDays: 100 },
  });
  await page.goto(`${url}/cleanup`);
  await page.getByRole('button', { name: 'Run the dry run' }).click();
  await page.getByRole('checkbox', { name: /Select Seven Winters of Salt/ }).check();
  await page.request.delete(`${url}/api/instances/radarr/api/v3/queue/3`);
  let asked = '';
  page.on('dialog', (confirm) => {
    asked = confirm.message();
    void confirm.accept();
  });
  await page.getByRole('button', { name: 'Delete selected (1)' }).click();
  await expect(page.getByText('1 of 1 deleted.')).toBeVisible();
  expect(asked).toContain('Seerr');
});

test('upcoming deletions are announced on a webhook', async ({ page }) => {
  const api = `${url}/api/cleanup`;
  expect((await page.request.post(`${api}/notification/test`, { data: {} })).status()).toBe(409);
  await page.request.put(`${api}/rules`, {
    data: { enabled: true, automatic: true, instances: ['radarr', 'sonarr'], unwatchedDays: 100 },
  });
  await page.goto(`${url}/cleanup`);
  const form = page.getByRole('form', { name: 'Notifications' });
  const address = form.getByLabel('Discord webhook');
  await address.fill('https://example.invalid/hook');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('✓', { exact: false })).toHaveCount(0);

  await address.fill('https://discord.com/api/webhooks/1/not-a-real-token');
  await form.getByRole('button', { name: 'Save' }).click();
  await expect(form.getByText('Webhook saved.')).toBeVisible();
  await form.getByRole('button', { name: 'Send a test' }).click();
  await expect(form.getByText('Test sent.')).toBeVisible();

  const checked = page.waitForResponse('**/api/cleanup/run');
  await page.getByRole('button', { name: 'Check now' }).click();
  expect((await checked).status()).toBe(204);

  await form.getByRole('button', { name: 'Remove the webhook' }).click();
  await expect(form.getByText('Webhook removed.')).toBeVisible();
});
