import { spawn, type ChildProcess } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { request as http, type APIRequestContext } from '@playwright/test';
import { WebSocket } from 'ws';

import { startFakeHub } from './fake-hub';
import { expect, test } from './fixtures';

// Runs its own server, with an instance that answers.
// Obviously fake, so that the secret scanner leaves it alone.
const key = 'fake'.repeat(4);
const port = 8768;
const code = 'e2e-setup-code-0123';

test.describe.configure({ mode: 'serial' });

let hub: Awaited<ReturnType<typeof startFakeHub>>;
let server: ChildProcess;
let directory: string;
let api: APIRequestContext;

test.beforeAll(async () => {
  hub = await startFakeHub(key);
  directory = await mkdtemp(join(tmpdir(), 'unifiarr-'));
  const config = join(directory, 'config.yaml');
  await writeFile(
    config,
    `instances:\n  - { id: tv, name: TV, type: sonarr, url: '${hub.url}', apiKeyEnv: KEY }\n`,
  );
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: `127.0.0.1:${port}`,
      UNIFIARR_CONFIG: config,
      UNIFIARR_DATA_DIR: directory,
      UNIFIARR_SETUP_CODE: code,
      GOCOVERDIR: resolve('coverage/go'),
      KEY: key,
    },
  });
  await new Promise<void>((done) => {
    server.stderr!.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('real-time connection established')) done();
    });
  });
  api = await http.newContext({ baseURL: `http://127.0.0.1:${port}` });
  await api.post('/api/auth/setup', {
    data: { code, username: 'admin', password: 'correct horse battery' },
  });
});

test.afterAll(async () => {
  await api.dispose();
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
  await hub.stop();
  await rm(directory, { recursive: true, force: true });
});

test('instances are listed and their health reported', async () => {
  const list = await (await api.get('/api/instances')).json();
  expect(list.instances).toEqual([{ id: 'tv', name: 'TV', type: 'sonarr' }]);

  const health = await (await api.get('/api/unified/health')).json();
  expect(health.instances[0]).toMatchObject({
    reachable: true,
    realtime: true,
    version: '4.0.0',
    apiVersion: 'v3',
    issues: [{ message: 'Disk almost full' }],
  });
});

test('the proxy relays the API without revealing the key', async () => {
  const response = await api.get('/api/instances/tv/api/v3/config/host');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ apiKey: '********', port: 8989 });
  expect((await api.get('/api/instances/tv/initialize.json')).status()).toBe(404);
});

test('messages of the instance reach the browser, masked', async () => {
  const { cookies } = await api.storageState();
  const socket = new WebSocket(`ws://127.0.0.1:${port}/api/events`, {
    headers: { Cookie: `${cookies[0]!.name}=${cookies[0]!.value}` },
  });
  await new Promise((done) => socket.once('open', done));
  const received = new Promise<string>((done) => socket.once('message', (d) => done(String(d))));
  hub.send('queue', { apiKey: key, size: 1 });

  expect(JSON.parse(await received)).toEqual({
    instanceId: 'tv',
    name: 'queue',
    body: { apiKey: '********', size: 1 },
  });
  socket.close();
});
