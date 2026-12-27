import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8789';

let server: ChildProcess;

test.beforeEach(async ({ page }) => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8789',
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
  await page.getByRole('link', { name: 'MCP server' }).click();
});

test.afterEach(async () => {
  const stopped = new Promise((done) => server.on('close', done));
  server.kill('SIGTERM');
  await stopped;
});

test('the MCP server answers only once on, to its token', async ({ page, playwright }) => {
  // A client of its own, without the session of the browser.
  const client = await playwright.request.newContext();
  const ask = (token: string) =>
    client.post(`${url}/mcp`, {
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json, text/event-stream' },
      data: { jsonrpc: '2.0', id: 1, method: 'tools/list' },
    });
  expect((await ask('none')).status()).toBe(404);

  await page.getByRole('button', { name: 'Turn on' }).click();
  const token = await page.getByLabel('Token').inputValue();
  expect((await ask('wrong')).status()).toBe(401);
  const listed = await ask(token);
  expect(await listed.text()).toContain('search_library');

  expect(await listed.text()).not.toContain('delete_title');
  page.on('dialog', (confirm) => void confirm.accept());
  await page.getByLabel('What it may do').selectOption('delete');
  await expect.poll(async () => (await ask(token)).text()).toContain('delete_title');
  await page.getByRole('button', { name: 'Turn off' }).click();
  await expect(page.getByText('The server is off.')).toBeVisible();
  expect((await ask(token)).status()).toBe(404);
  await client.dispose();
});
