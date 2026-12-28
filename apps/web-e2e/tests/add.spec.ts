import { spawn, type ChildProcess } from 'node:child_process';
import { resolve } from 'node:path';

import { request as playwrightRequest } from '@playwright/test';

import { expect, test } from './fixtures';

const url = 'http://127.0.0.1:8774';

let server: ChildProcess;

test.beforeAll(async () => {
  server = spawn(resolve('../server/dist/unifiarr-e2e'), {
    env: {
      UNIFIARR_ADDR: '127.0.0.1:8774',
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

async function signIn(page: import('@playwright/test').Page) {
  await page.goto(url);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

test('one search adds series and movies to the chosen instance', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Add', exact: true }).click();
  // The library has a search box too: this one is named.
  const search = page.getByRole('searchbox', { name: 'Search for a series or a movie' });

  await search.fill('harbour of');
  await search.press('Enter');
  const series = page.getByRole('listitem', { name: 'Harbour of Echoes' });
  await series.getByRole('button', { name: /^\+ / }).click();
  await series.getByRole('button', { name: /^Add to / }).click();
  await expect(page.getByRole('heading', { name: 'Harbour of Echoes' })).toBeVisible();

  await page.getByRole('link', { name: 'Add', exact: true }).click();
  await search.fill('semaphore');
  await search.press('Enter');
  const movie = page.getByRole('listitem', { name: 'The Last Semaphore' });
  await movie.getByRole('button', { name: /4K/ }).click();
  await movie.getByRole('button', { name: /^Add to / }).click();
  await expect(page.getByRole('heading', { name: 'The Last Semaphore' })).toBeVisible();

  await page.getByRole('link', { name: 'Add', exact: true }).click();
  await search.fill('semaphore');
  await search.press('Enter');
  await expect(movie.getByRole('link', { name: /✓ In/ })).toBeVisible();
});

test('root folders are listed, added and removed', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  const section = page.locator('section').first();
  await section.getByRole('button', { name: 'Browse' }).click();
  await section.getByRole('button', { name: 'demo', exact: true }).click();
  await section.getByRole('button', { name: 'new', exact: true }).click();
  await section.getByRole('button', { name: 'Parent folder' }).click();
  await section.getByRole('button', { name: 'new', exact: true }).click();
  await section.getByRole('textbox', { name: 'Folder path' }).fill('/demo/typed');
  await section.getByRole('textbox', { name: 'Folder path' }).fill('/demo/new/');
  await section.getByRole('button', { name: 'Add root folder' }).click();
  const added = section.getByRole('button', { name: 'Remove the folder /demo/new/' });
  await expect(added).toBeVisible();
  page.once('dialog', (dialog) => dialog.accept());
  await added.click();
  await expect(added).toHaveCount(0);
});

test('the search names the instances that do not answer', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/unified/search*', (route) =>
    route.fulfill({ json: { results: [], unavailable: [{ instanceId: 'radarr' }] } }),
  );
  await page.getByRole('link', { name: 'Add', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search for a series or a movie' });
  await search.fill('anything');
  await search.press('Enter');
  await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
});

test('the folders of a root folder are imported', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.locator('section').first().getByRole('link', { name: 'Import from /demo/tv' }).click();
  const box = page.getByRole('checkbox', { name: 'The Glass Orchard' });
  await expect(page.getByText('No match found.')).toBeVisible();
  // Nothing ticked: nothing happens.
  await page.getByRole('button', { name: 'Import selected' }).click();
  await box.check();
  await page.getByRole('button', { name: 'Import selected' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();
  await expect(box).toHaveCount(0);
});

test('many folders are shown a page at a time', async ({ page }) => {
  await signIn(page);
  const unmappedFolders = Array.from({ length: 21 }, (_, index) => ({
    name: `Folder ${index}`,
    path: `/demo/tv/${index}`,
  }));
  await page.route('**/rootfolder/1', (route) =>
    route.fulfill({ json: { id: 1, path: '/demo/tv', unmappedFolders } }),
  );
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.locator('section').first().getByRole('link', { name: 'Import from /demo/tv' }).click();
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(page.getByRole('checkbox', { name: 'Folder 20' })).toBeVisible();
});

test('suggested movies are added or excluded', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Discover' }).click();
  const first = page.getByRole('listitem', { name: 'Tidewater Road' });
  await first.getByRole('checkbox').check();
  await first.getByRole('checkbox').uncheck();
  await first.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Add selected (1)' }).click();
  await expect(first).toHaveCount(0);

  const second = page.getByRole('listitem', { name: 'A Lantern for June' });
  await second.getByRole('checkbox').check();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Exclude selected' }).click();
  await expect(second).toHaveCount(0);
  await page.getByRole('checkbox', { name: 'Show excluded' }).check();
  await expect(second.getByText('✗ Excluded')).toBeVisible();
  for (const source of ['recommendation', 'trending', 'list', 'popular']) {
    await page.getByRole('combobox', { name: 'Source' }).selectOption(source);
  }
  await page.getByRole('button', { name: 'Refresh lists' }).click();
  await expect(page.getByText('✓ Request sent.')).toBeVisible();

  const instances = page.getByRole('combobox', { name: 'Instance' });
  await instances.selectOption({ index: 1 });

  const many = Array.from({ length: 31 }, (_, index) => ({
    title: `Movie ${index}`,
    tmdbId: index + 1,
    year: 2000,
    remotePoster: 'https://image.tmdb.org/t/p/original/none.jpg',
  }));
  await page.route('https://image.tmdb.org/**', (route) => route.fulfill({ status: 404 }));
  await page.route('**/importlist/movie?*', (route) => route.fulfill({ json: many }));
  await instances.selectOption({ index: 0 });
  await page.getByRole('button', { name: 'Show more' }).click();
  await expect(page.getByRole('listitem', { name: 'Movie 30' })).toBeVisible();
});

test('missing and cutoff unmet titles are searched and monitored', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Wanted' }).click();
  const rows = page.getByRole('main').getByRole('listitem');
  const instances = page.getByRole('combobox', { name: 'Instance' });
  for (const index of [0, 1]) {
    await instances.selectOption({ index });
    const box = rows.first().getByRole('checkbox');
    await box.check();
    await box.uncheck();
    await box.check();
    for (const name of ['Search selected (1)', 'Search all']) {
      await page.getByRole('button', { name }).click();
      await expect(page.getByText('✓ Request sent.')).toBeVisible();
    }
    await rows
      .first()
      .getByRole('button', { name: /^Stop monitoring/ })
      .click();
    await expect(page.getByText('✓ Request sent.')).toBeVisible();
  }
  await page.getByRole('combobox', { name: 'List' }).selectOption('cutoff');
  await page.getByRole('checkbox', { name: 'Monitored' }).uncheck();
  await expect(page.getByRole('button', { name: 'Search all' })).toBeVisible();

  const records = Array.from({ length: 20 }, (_, index) => ({
    id: index + 1,
    title: `Movie ${index}`,
    year: 2000,
    monitored: false,
  }));
  await page.route('**/wanted/**', (route) =>
    route.fulfill({ json: { totalRecords: 45, records } }),
  );
  await page.getByRole('checkbox', { name: 'Monitored' }).check();
  await page.getByRole('button', { name: 'Next ›' }).click();
  await expect(page.getByText('Page 2 of 3')).toBeVisible();
  await page.getByRole('button', { name: '‹ Previous' }).click();
  await expect(page.getByText('Page 1 of 3')).toBeVisible();
});

test('a series, a movie and collections are edited', async ({ page }) => {
  await signIn(page);
  const done = page.getByText('✓ Request sent.');
  for (const title of ['Copper Valley', 'Seven Winters of Salt']) {
    await page.getByRole('link', { name: 'Library', exact: true }).click();
    await page.getByRole('listitem', { name: title }).click({ position: { x: 20, y: 20 } });
    await page.getByRole('button', { name: 'Edit' }).click();
    const form = page.getByRole('form', { name: 'Edit' });
    await form.getByRole('combobox', { name: 'Quality profile' }).selectOption('2');
    await form.getByRole('textbox', { name: 'Folder path' }).fill('/demo/elsewhere');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(done).toBeVisible();
    await form.getByRole('combobox', { name: 'Move to root folder' }).selectOption({ index: 1 });
    await form.getByRole('checkbox', { name: 'Move the files' }).check();
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(form.getByRole('textbox', { name: 'Folder path' })).toBeVisible();
    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(form).toHaveCount(0);
  }

  await page.getByRole('link', { name: 'Collections' }).click();
  const section = page.locator('section').first();
  const collection = section.locator('details').first();
  await collection.locator('summary').click();
  const box = collection.getByRole('checkbox');
  await box.check();
  await box.uncheck();
  await box.check();
  const form = section.getByRole('form', { name: 'Edit selected' });
  await form.getByRole('combobox', { name: 'Monitor collection' }).selectOption('yes');
  await form.getByRole('button', { name: 'Edit selected (1)' }).click();
  await expect(section.getByText('✓ Request sent.').first()).toBeVisible();
  await expect(collection.locator('summary')).toContainText('● Monitored');
  await section.getByRole('button', { name: 'Refresh collections' }).click();
  await expect(section.getByText('✓ Request sent.').first()).toBeVisible();
});

test('releases are searched by hand and downloaded', async ({ page }) => {
  await signIn(page);
  for (const [title, button] of [
    ['Copper Valley', 'Interactive search of season 2'],
    ['Copper Valley', /^Interactive search of episode/],
    ['Seven Winters of Salt', 'Interactive search'],
  ] as const) {
    await page.getByRole('link', { name: 'Library', exact: true }).click();
    await page.getByRole('listitem', { name: title }).click({ position: { x: 20, y: 20 } });
    await page.getByRole('button', { name: button, exact: true }).first().click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('button', { name: 'Download Demo.Release.1080p.WEB-DL' }).click();
    await expect(dialog.getByText('✓ Request sent.')).toBeVisible();
    // Only a release that cannot be mapped asks to confirm.
    page.once('dialog', (question) => question.dismiss());
    await dialog.getByRole('button', { name: 'Download Unrecognised.Release' }).click();
    page.once('dialog', (question) => question.accept());
    await dialog.getByRole('button', { name: 'Download Unrecognised.Release' }).click();
    await expect(dialog.getByText('✓ Request sent.')).toHaveCount(2);
    await dialog.getByRole('button', { name: 'Close' }).click();
    await expect(dialog).toHaveCount(0);
  }

  // The demonstration has no Sonarr v5: answer as one would.
  const v5 = {
    release: { guid: 'v5', indexerId: 1, title: 'Nested', size: 1, age: 1, protocol: 'usenet' },
    decision: { rejections: [{ message: 'Unknown series' }] },
  };
  await page.route('**/release?*', (route) => route.fulfill({ json: [v5] }));
  const search = page.getByRole('button', { name: 'Interactive search', exact: true });
  await search.click();
  await expect(page.getByRole('dialog').getByText('⚠ Unknown series')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

  await page.route('**/release?*', (route) => route.fulfill({ json: [] }));
  await search.click();
  await expect(page.getByRole('dialog').getByText('No release was found.')).toBeVisible();
});

test('files are corrected, renamed and deleted in bulk', async ({ page }) => {
  await signIn(page);
  for (const title of ['Night Shift at Pier Nine', 'Paper Comet']) {
    await page.getByRole('link', { name: 'Library', exact: true }).click();
    const card = page.getByRole('listitem', { name: title });
    await card.getByRole('link').first().click();
    const dialog = page.getByRole('dialog');
    const close = () => dialog.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('button', { name: 'Rename files' }).click();
    await dialog.getByRole('button', { name: 'Rename' }).click();
    await expect(dialog.getByText('✓ Request sent.')).toBeVisible();
    await close();

    await page.getByRole('button', { name: 'Manage files' }).click();
    const box = dialog.getByRole('checkbox').first();
    await box.check();
    await box.uncheck();
    await box.check();
    await dialog.getByRole('combobox', { name: 'Quality' }).selectOption('7');
    await dialog.getByRole('listbox', { name: 'Languages' }).selectOption('2');
    await dialog.getByRole('listbox', { name: 'Indexer flags' }).selectOption('1');
    await dialog.getByRole('textbox', { name: 'Release group' }).fill('CHECKED');
    await dialog.getByRole('button', { name: 'Change selected (1)' }).click();
    await expect(dialog.getByRole('cell', { name: 'CHECKED' })).toBeVisible();
    const count = await dialog.getByRole('checkbox').count();
    page.once('dialog', (question) => question.dismiss());
    await dialog.getByRole('button', { name: 'Delete selected' }).click();
    page.once('dialog', (question) => question.accept());
    await dialog.getByRole('button', { name: 'Delete selected' }).click();
    await expect(dialog.getByRole('checkbox')).toHaveCount(count - 1);
    await close();
  }
  await page.route('**/rename?*', (route) => route.fulfill({ json: [] }));
  await page.getByRole('button', { name: 'Rename files' }).click();
  await expect(page.getByRole('dialog').getByText(/already named/)).toBeVisible();
});

test('several titles are changed at once', async ({ page }) => {
  await signIn(page);
  const open = async (instance: string) => {
    await page.getByRole('link', { name: 'Library', exact: true }).click();
    await page.getByRole('link', { name: 'Edit several' }).click();
    // The library has an instance filter of its own: wait for the page.
    await expect(page.getByRole('heading', { name: 'Edit several' })).toBeVisible();
    await page.getByRole('combobox', { name: 'Instance' }).selectOption({ label: instance });
  };
  const done = page.getByText('✓ Request sent.');

  for (const instance of ['Sonarr', 'Radarr 4K']) {
    await open(instance);
    await page.getByRole('button', { name: 'Select all' }).click();
    await page.getByRole('button', { name: 'Select none' }).click();
    // A title that no later test needs.
    const rows = page.getByRole('row');
    const row = instance === 'Sonarr' ? rows.last() : rows.nth(1);
    const box = row.getByRole('checkbox');
    await box.check();
    await box.uncheck();
    await box.check();
    const form = page.getByRole('form', { name: 'Edit selected' });
    await form.getByRole('combobox', { name: 'Quality profile' }).selectOption('2');
    await form.getByRole('button', { name: 'Change selected (1)' }).click();
    await expect(done).toBeVisible();
    if (instance === 'Sonarr') {
      await page.getByRole('button', { name: 'Apply' }).click();
      await expect(done).toBeVisible();
    }
    for (const name of ['Update all', 'Update selected']) {
      await page.getByRole('button', { name }).click();
      await expect(done).toBeVisible();
    }
    for (const name of ['Rename the files of the selected', 'Delete selected']) {
      page.once('dialog', (question) => question.dismiss());
      await page.getByRole('button', { name }).click();
    }
    page.once('dialog', (question) => question.accept());
    await page.getByRole('button', { name: 'Rename the files of the selected' }).click();
    await expect(done).toBeVisible();
    const before = await rows.count();
    page.once('dialog', (question) => question.accept());
    await page.getByRole('button', { name: 'Delete selected' }).click();
    await expect(rows).toHaveCount(before - 1);
  }
});

test('files, then a series and a movie are deleted', async ({ page }) => {
  await signIn(page);
  for (const [title, button] of [
    ['Copper Valley', /^Delete the file of episode/],
    ['Seven Winters of Salt', 'Delete file'],
  ] as const) {
    await page.getByRole('link', { name: 'Library', exact: true }).click();
    const card = page.getByRole('listitem', { name: title });
    await card.click({ position: { x: 20, y: 20 } });
    const files = page.getByRole('button', { name: button });
    await expect(files.first()).toBeVisible();
    const count = await files.count();
    page.once('dialog', (dialog) => dialog.accept());
    await files.first().click();
    await expect(files).toHaveCount(count - 1);
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'Delete files' })).not.toBeChecked();
    await page.getByRole('button', { name: 'Confirm deletion' }).click();
    await expect(page).toHaveURL(/\/library/);
    await expect(card).toHaveCount(0);
  }
});

test('the calendar is read by another application through its own link', async ({ page }) => {
  await signIn(page);
  await page.getByRole('link', { name: 'Calendar' }).click();
  await page.getByRole('button', { name: 'iCal feed' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Create a link' }).click();
  const link = dialog.getByRole('textbox', { name: 'Link' });
  await link.focus();
  await dialog.getByRole('checkbox', { name: /unmonitored/i }).check();
  await dialog.getByRole('checkbox', { name: 'All day events' }).check();
  const address = await link.inputValue();
  // Without any session.
  const stranger = await playwrightRequest.newContext();
  const calendar = await stranger.get(address);
  expect(await calendar.text()).toContain('BEGIN:VEVENT');
  expect((await stranger.get(address.replace(/token=[^&]+/, 'token=wrong'))).status()).toBe(401);
  const origin = new URL(address).origin;
  expect((await stranger.get(`${origin}/api/calendar-feed`)).status()).toBe(401);

  page.once('dialog', (question) => question.dismiss());
  await dialog.getByRole('button', { name: 'Replace the link' }).click();
  page.once('dialog', (question) => question.accept());
  await dialog.getByRole('button', { name: 'Replace the link' }).click();
  await expect(link).not.toHaveValue(address);
  expect((await stranger.get(address)).status()).toBe(401);
  page.once('dialog', (question) => question.dismiss());
  await dialog.getByRole('button', { name: 'Disable the link' }).click();
  page.once('dialog', (question) => question.accept());
  await dialog.getByRole('button', { name: 'Disable the link' }).click();
  await expect(dialog.getByText('○ No link is active.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Close' }).click();
  // A closed dialog is hidden at once, and removed a moment later.
  await expect(page.locator('dialog')).toHaveCount(0);
  await stranger.dispose();
});
