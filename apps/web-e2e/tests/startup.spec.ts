import { spawn } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { startFakeHub } from './fake-hub';
import { expect, test } from './fixtures';

// Runs the server binary until it exits, or stops it once it logs `until`.
async function boot(env: Record<string, string>, until = '"listening"', args: string[] = []) {
  const server = spawn(resolve('../server/dist/unifiarr-e2e'), args, {
    env: { UNIFIARR_ADDR: '127.0.0.1:0', GOCOVERDIR: resolve('coverage/go'), ...env },
  });
  let logs = '';
  server.stderr.on('data', (chunk: Buffer) => {
    logs += chunk.toString();
    if (logs.includes(until)) server.kill('SIGTERM');
  });
  const code = await new Promise<number | null>((done) => server.on('close', done));
  return { code, logs };
}

let directory: string;

test.beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'unifiarr-'));
});

test.afterAll(async () => {
  await rm(directory, { recursive: true, force: true });
});

async function configuration(content: string) {
  const path = join(directory, 'config.yaml');
  await writeFile(path, content);
  return { UNIFIARR_CONFIG: path, UNIFIARR_DATA_DIR: join(directory, 'data') };
}

const instance = `
instances:
  - { id: a, name: A, type: sonarr, url: 'http://127.0.0.1:1', apiKeyEnv: KEY }
`;

test('starts with its instances and never logs their keys', async () => {
  const env = await configuration(instance);
  const { code, logs } = await boot({
    ...env,
    KEY: 'super-secret-key',
    UNIFIARR_LOG_LEVEL: 'debug',
  });
  expect(code).toBe(0);
  expect(logs).toContain('instance configured');
  expect(logs).not.toContain('super-secret-key');
});

test('starts without any instance', async () => {
  const { code, logs } = await boot(await configuration(''));
  expect(code).toBe(0);
  expect(logs).toContain('no instance is configured');
});

for (const [problem, content, message] of [
  ['an unknown field', 'instance: []', 'field instance not found'],
  ['a missing key', instance, 'the variable named by apiKeyEnv is empty'],
  [
    'several mistakes',
    "instances:\n  - { id: 'A', name: '', type: x, url: 'ftp://a', apiKeyFile: /nowhere }\n",
    'type must be',
  ],
] as const) {
  test(`refuses to start with ${problem}`, async () => {
    const { code, logs } = await boot(await configuration(content));
    expect(code).toBe(1);
    expect(logs).toContain(message);
  });
}

test('refuses to start with a missing configuration or a bad setting', async () => {
  const env = await configuration('');
  for (const bad of [
    { ...env, UNIFIARR_CONFIG: join(directory, 'absent.yaml') },
    { ...env, UNIFIARR_DATA_DIR: join(directory, 'config.yaml') },
    { ...env, UNIFIARR_LOG_LEVEL: 'loud' },
    { ...env, UNIFIARR_ADDR: 'not an address' },
  ]) {
    expect((await boot(bad)).code).toBe(1);
  }
});

test('follows an instance in real time', async () => {
  const hub = await startFakeHub('hub-key');
  const env = await configuration(instance.replace('http://127.0.0.1:1', hub.url));
  const { code, logs } = await boot(
    { ...env, KEY: 'hub-key', UNIFIARR_LOG_LEVEL: 'debug' },
    'real-time message',
  );
  await hub.stop();

  expect(code).toBe(0);
  expect(logs).toContain('real-time connection established');
  expect(logs).toContain('real-time message');
});

test('logs a setup code until an account exists, and can reset the accounts', async () => {
  const env = await configuration('');
  const first = await boot(env);
  expect(first.logs).toMatch(/"code":"[A-Z2-7]{26}"/);

  const reset = await boot(env, undefined, ['reset-users']);
  expect(reset.code).toBe(0);
  expect(reset.logs).toContain('accounts removed');
  expect((await boot(env, undefined, ['nope'])).code).toBe(1);
});

test('refuses a short setup code or an invalid proxy', async () => {
  const env = await configuration('');
  expect((await boot({ ...env, UNIFIARR_SETUP_CODE: 'short' })).code).toBe(1);
  expect((await boot({ ...env, UNIFIARR_TRUSTED_PROXIES: 'nope' })).code).toBe(1);
});
