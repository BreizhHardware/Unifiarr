import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8769';

test.describe.configure({ mode: 'serial' });

let server: ChildProcess;

test.beforeAll(async () => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8769',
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

test('the demonstration offers fictional instances and keeps writes in memory', async ({
  page,
}) => {
  await page.goto(url);
  await expect(page.getByText('Demonstration: sign in as demo')).toBeVisible();
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('status')).toHaveText('✓ Signed in as demo');

  const api = page.request;
  const health = await (await api.get(`${url}/api/unified/health`)).json();
  expect(health.instances).toHaveLength(4);
  expect(health.instances.every((i: { reachable: boolean }) => i.reachable)).toBe(true);

  const series = await (await api.get(`${url}/api/instances/sonarr/api/v3/series`)).json();
  const poster = await api.get(`${url}/api/instances/sonarr${series[0].images[0].url}`);
  expect(poster.headers()['content-type']).toBe('image/svg+xml');

  const library = await (await api.get(`${url}/api/unified/library`)).json();
  const shared = library.titles.find((t: { title: string }) => t.title === 'Paper Comet');
  expect(shared.copies).toHaveLength(2);
  const image = await api.get(`${url}${shared.poster}`);
  expect(image.headers()['content-type']).toBe('image/svg+xml');
  // Kept by the browser, unlike the rest of the API.
  expect(image.headers()['cache-control']).toBe('private, max-age=3600');

  const tags = `${url}/api/instances/radarr/api/v3/tag`;
  expect((await api.post(tags, { data: { label: 'demo' } })).status()).toBe(201);
  expect(await (await api.get(tags)).json()).toHaveLength(2);
});
