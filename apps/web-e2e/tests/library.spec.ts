import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8771';

let server: ChildProcess;

test.beforeAll(async () => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8771',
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

test.beforeEach(async ({ page }) => {
  await page.goto(url);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('listitem', { name: 'Paper Comet' })).toBeVisible();
});

test('the library merges the instances and can be searched, sorted and filtered', async ({
  page,
}) => {
  const comet = page.getByRole('listitem', { name: 'Paper Comet' }).first();
  await expect(comet).toContainText('Movie');
  await expect(comet).toContainText('Radarr 4K:');
  await expect(comet.locator('img')).toHaveJSProperty('complete', true);

  await page.getByRole('button', { name: 'RSS sync' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search', exact: true }).fill('orbit');
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Orbit of Sparrows']);
  await page.getByRole('searchbox', { name: 'Search', exact: true }).fill('nothing like this');
  await expect(page.getByText('No title matches.')).toBeVisible();
  await page.getByRole('searchbox', { name: 'Search', exact: true }).fill('');

  const choose = (label: string, value: string) =>
    page.getByRole('combobox', { name: label, exact: true }).selectOption(value);
  for (const [label, value] of [
    ['Type', 'series'],
    ['Type', 'all'],
    ['Instance', 'radarr-4k'],
    ['Instance', 'all'],
    ['State', 'monitored'],
    ['State', 'unmonitored'],
    ['State', 'missing'],
    ['State', 'all'],
    ['Sort by', 'year'],
    ['Sort by', 'added'],
    ['Sort by', 'size'],
    ['Sort by', 'title'],
  ] as const) {
    await choose(label, value);
    await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
  }
  await page
    .getByRole('navigation', { name: 'Jump to a letter' })
    .getByRole('button')
    .last()
    .click();

  await choose('View', 'overview');
  await expect(page.getByText('A fictional title').first()).toBeVisible();
  await choose('View', 'table');
  await expect(page.getByRole('row', { name: /Paper Comet.*Radarr 4K/ })).toBeVisible();
});

test('the library follows changes and survives failures', async ({ page }) => {
  await page.clock.install();
  let send: (message: string) => void = () => {};
  await page.routeWebSocket('**/api/events', (socket) => {
    send = (message) => socket.send(message);
  });
  await page.reload();
  await expect(page.getByRole('listitem', { name: 'Paper Comet' })).toBeVisible();

  await page.route('**/api/unified/library', (route) =>
    route.fulfill({
      json: {
        titles: [
          {
            key: 'k',
            type: 'movie',
            title: 'Bare',
            sortTitle: '1',
            year: 1,
            overview: '',
            copies: [
              { instanceId: 'gone', id: 1, monitored: true, fileCount: 0, expectedCount: 1 },
            ],
          },
        ],
        unavailable: [{ instanceId: 'sonarr', error: 'unreachable' }],
      },
    }),
  );
  send('{"name":"movie"}');
  send('{"name":"series"}');
  await expect
    .poll(async () => {
      await page.clock.runFor(1000);
      return page.getByRole('listitem', { name: 'Bare' }).count();
    })
    .toBe(1);
  await expect(page.getByText('✗ Titles missing from: Sonarr')).toBeVisible();

  await page.route('**/api/unified/library', (route) =>
    route.fulfill({ status: 500, json: { error: 'internal' } }),
  );
  send('{"name":"movie"}');
  await expect
    .poll(async () => {
      await page.clock.runFor(1000);
      return page.getByText('Something went wrong').count();
    })
    .toBe(1);
});

test('a missing title is searched for to be added', async ({ page }) => {
  const header = page.getByRole('search', { name: 'Find a title' });
  const box = header.getByRole('searchbox');
  await box.fill('orbit');
  await expect(header.getByRole('link', { name: /Orbit/ }).first()).toBeVisible();
  await box.press('Escape');
  await expect(box).toHaveValue('');
  await page.getByRole('searchbox', { name: 'Search', exact: true }).fill('Captain');
  await page.getByRole('link', { name: 'Search for “Captain” to add it' }).click();
  await expect(page.getByRole('searchbox', { name: 'Search for a series or a movie' })).toHaveValue(
    'Captain',
  );
  await box.fill('Captain');
  await box.press('Enter');
  await expect(box).toHaveValue('');
});
