import { expect, test, type Page } from '@playwright/test';

// These tests write to the instances: they only ever run against the disposable ones.
const account = { username: 'admin', password: 'correct horse battery' };

// The API each instance is driven with. Sonarr v5 lacks some routes: v3 has them.
const instances = [
  { id: 'sonarr-v4', name: 'Sonarr v4', health: 'v3', api: 'v3' },
  { id: 'sonarr-v5', name: 'Sonarr v5', health: 'v5', api: 'v3' },
  { id: 'radarr', name: 'Radarr', health: 'v3', api: 'v3' },
  { id: 'radarr-4k', name: 'Radarr 4K', health: 'v3', api: 'v3' },
  { id: 'prowlarr', name: 'Prowlarr', health: 'v1', api: 'v1' },
];

test.describe.configure({ mode: 'serial' });

let page: Page;

test.beforeAll(async ({ browser }) => {
  expect(process.env.SEED_API_KEY, 'use .devcontainer/test-instances.sh').toBeTruthy();
  page = await browser.newPage();
});

test.afterAll(async () => {
  await page.close();
});

test('the first account sees every instance connected', async () => {
  await page.goto('/');
  await page.getByLabel('Setup code').fill('live-setup-code-0123');
  await page.getByLabel('Username').fill(account.username);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Create the account' }).click();
  await page.getByRole('link', { name: 'System status' }).click();

  for (const instance of instances) {
    const card = page.getByRole('listitem', { name: instance.name, exact: true });
    // Warnings are normal on an empty instance.
    await expect(card).toContainText(/Healthy|Warnings/);
    await expect(card).toContainText('● Live updates');
  }
});

test('versions are detected', async () => {
  const health = await (await page.request.get('/api/unified/health')).json();
  for (const instance of instances) {
    const found = health.instances.find((i: { id: string }) => i.id === instance.id);
    expect(found).toMatchObject({ reachable: true, apiVersion: instance.health });
    expect(found.version).toMatch(/^\d+\./);
    console.log(`${instance.name}: ${found.version} (API ${found.apiVersion})`);
  }
});

for (const instance of instances) {
  test(`${instance.name}: reading, writing and secrets through the proxy`, async () => {
    const base = `/api/instances/${instance.id}/api/${instance.api}`;

    const host = await page.request.get(`${base}/config/host`);
    expect(host.status()).toBe(200);
    expect((await host.json()).apiKey).toBe('********');
    expect(await host.text()).not.toContain(process.env.SEED_API_KEY);

    const created = await page.request.post(`${base}/tag`, { data: { label: 'unifiarr-e2e' } });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    expect(await (await page.request.get(`${base}/tag`)).text()).toContain('unifiarr-e2e');
    expect((await page.request.delete(`${base}/tag/${id}`)).status()).toBe(200);
  });
}

test('the library merges the titles of every instance', async () => {
  const { titles, unavailable } = await (await page.request.get('/api/unified/library')).json();
  expect(unavailable).toEqual([]);
  const holders = (key: string) =>
    titles
      .find((title: { key: string }) => title.key === key)
      .copies.map((copy: { instanceId: string }) => copy.instanceId);
  // The same series on Sonarr v4 and v5, the same movie on both Radarr.
  expect(holders('series:tvdb:73587')).toEqual(['sonarr-v4', 'sonarr-v5']);
  expect(holders('movie:tmdb:10331')).toEqual(['radarr', 'radarr-4k']);

  for (const title of titles) {
    // The artwork is downloaded shortly after a title is added.
    await expect.poll(async () => (await page.request.get(title.poster)).status()).toBe(200);
  }
});

test('the pages of a series open with both Sonarr APIs', async () => {
  for (const name of ['Sonarr v4', 'Sonarr v5']) {
    await page.goto('/library');
    const show = page.getByRole('listitem', { name: 'The Twilight Zone' });
    await show.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name: 'The Twilight Zone' })).toBeVisible();
    // Five seasons, and episodes that were never downloaded.
    await expect(page.getByText(/Season 5 ·/)).toBeVisible();
    await expect(page.getByRole('cell', { name: '✗ Missing' }).first()).toBeVisible();
  }
});

test('the pages of a movie open on both Radarr', async () => {
  for (const name of ['Radarr', 'Radarr 4K']) {
    await page.goto('/library');
    const film = page.getByRole('listitem', { name: 'Night of the Living Dead' });
    await film.getByRole('link', { name, exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Night of the Living Dead' })).toBeVisible();
    await expect(page.getByText(/ min · .*✗ Missing files/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Cast' })).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
});

test('the calendar merges both Sonarr and both Radarr', async () => {
  const entries = async (start: string, end: string) =>
    (await (await page.request.get(`/api/unified/calendar?start=${start}&end=${end}`)).json())
      .entries as { title: string; holders: { instanceId: string; titleId: number }[] }[];
  // The Twilight Zone started in October 1959, Night of the Living Dead was released in 1968.
  const [first] = await entries('1959-10-01T00:00:00Z', '1959-10-05T00:00:00Z');
  expect(first?.title).toBe('The Twilight Zone');
  expect(first?.holders.map((holder) => holder.instanceId)).toEqual(['sonarr-v4', 'sonarr-v5']);
  const films = await entries('1968-09-01T00:00:00Z', '1968-11-30T00:00:00Z');
  const film = films.find((entry) => entry.title === 'Night of the Living Dead');
  expect(film?.holders.map((holder) => holder.instanceId)).toEqual(['radarr', 'radarr-4k']);
});

test('the collections of both Radarr are listed', async () => {
  await page.goto('/collections');
  for (const name of ['Radarr', 'Radarr 4K']) {
    const section = page.getByRole('region', { name, exact: true });
    // Night of the Living Dead belongs to a collection.
    await expect(section.getByText(/in the library ·/).first()).toBeVisible();
    await expect(section.getByRole('alert')).toHaveCount(0);
  }
});

test('monitoring and searches work from the pages', async () => {
  const open = async (title: string, instance: string) => {
    await page.goto('/library');
    const card = page.getByRole('listitem', { name: title });
    await card.getByRole('link', { name: instance, exact: true }).click();
  };
  const done = page.getByText('✓ Request sent.');
  for (const instance of ['Sonarr v4', 'Sonarr v5']) {
    await open('The Twilight Zone', instance);
    const header = page.getByText(/1959 · .* · [●○]/);
    // On, then off again.
    await page.getByRole('button', { name: 'Monitor', exact: true }).first().click();
    await expect(header).toContainText('● Monitored');
    await page.getByRole('button', { name: 'Stop monitoring', exact: true }).first().click();
    await expect(header).toContainText('○ Not monitored');
    const season = page.locator('details').first();
    await season.locator('p button').first().click();
    await expect(done).toBeVisible();
    await season.locator('p button').first().click();
    await expect(done).toBeVisible();
    await page
      .getByRole('button', { name: /onitor(ing)? episode 1$/ })
      .first()
      .click();
    await expect(done).toBeVisible();
    for (const name of ['Refresh and scan', 'Search monitored', 'Search this season']) {
      await page.getByRole('button', { name }).first().click();
      await expect(done).toBeVisible();
    }
  }
  await open('Night of the Living Dead', 'Radarr');
  await page.getByRole('button', { name: 'Monitor', exact: true }).click();
  await expect(page.getByText(/ min · ● Monitored/)).toBeVisible();
  await page.getByRole('button', { name: 'Stop monitoring' }).click();
  await expect(page.getByText(/ min · ○ Not monitored/)).toBeVisible();
  for (const name of ['Refresh and scan', 'Search this movie']) {
    await page.getByRole('button', { name }).click();
    await expect(done).toBeVisible();
  }
});

test('a title is found and added from the single search', async () => {
  for (const [term, title, instance, route] of [
    ['bonanza', 'Bonanza', 'Sonarr v5', 'series'],
    ['bonanza', 'Bonanza', 'Sonarr v4', 'series'],
    ['nosferatu 1922', 'Nosferatu', 'Radarr', 'movie'],
  ] as const) {
    await page.goto(`/add?term=${encodeURIComponent(term)}`);
    const result = page.getByRole('listitem', { name: title, exact: true }).first();
    const add = result.getByRole('button', { name: `+ ${instance}`, exact: true });
    const present = result.getByRole('link', { name: `✓ In ${instance}`, exact: true });
    // A second run finds it already there.
    await expect(add.or(present)).toBeVisible();
    if (await present.isVisible()) continue;
    await add.click();
    await result.getByRole('button', { name: `Add to ${instance}` }).click();
    // A fresh instance fetches the metadata before it answers.
    await expect(page).toHaveURL(new RegExp(`/${route}/[^/]+/\\d+$`), { timeout: 30_000 });
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
  }
});

test('a folder of a root folder is imported', async () => {
  for (const [instance, folder] of [
    ['Sonarr v4', 'The Andy Griffith Show'],
    ['Sonarr v5', 'The Andy Griffith Show'],
    ['Radarr', 'Sherlock Jr. (1924)'],
  ] as const) {
    await page.goto('/settings');
    const section = page.getByRole('region', { name: instance, exact: true });
    await section.getByRole('link', { name: 'Import from /media' }).click();
    const box = page.getByRole('checkbox', { name: folder });
    const nothing = page.getByRole('listitem').filter({ hasText: folder });
    await expect(page.getByRole('button', { name: 'Import selected' })).toBeVisible();
    // A second run finds it imported already.
    if (!(await nothing.count())) continue;
    // The folder is searched for on a metadata service, which can be slow.
    await expect(box).toBeEnabled({ timeout: 30_000 });
    await box.check();
    await page.getByRole('button', { name: 'Import selected' }).click();
    await expect(page.getByText('✓ Request sent.')).toBeVisible();
    await expect(box).toHaveCount(0);
  }
});

test('a suggested movie is excluded, another added', async () => {
  await page.goto('/discover');
  const first = page.getByRole('main').getByRole('listitem').first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  for (const action of [/^Add selected/, /^Exclude selected/]) {
    const title = (await first.getAttribute('aria-label'))!;
    // Two suggestions can share a title.
    const sameTitle = page.getByRole('listitem', { name: title, exact: true });
    const before = await sameTitle.count();
    await first.getByRole('checkbox').check();
    // Only excluding asks to confirm.
    if (String(action).includes('Exclude')) page.once('dialog', (dialog) => dialog.accept());
    await page.getByRole('button', { name: action }).click();
    await expect(sameTitle).toHaveCount(before - 1, {
      timeout: 30_000,
    });
  }
});

test('the wanted lists of every instance are read and searched', async () => {
  await page.goto('/wanted');
  const instances = page.getByRole('combobox', { name: 'Instance' });
  for (const instance of ['Sonarr v4', 'Sonarr v5', 'Radarr']) {
    await instances.selectOption({ label: instance });
    for (const list of ['cutoff', 'missing']) {
      await page.getByRole('combobox', { name: 'List' }).selectOption(list);
      await page.getByRole('button', { name: 'Search all' }).click();
      await expect(page.getByText('✓ Request sent.')).toBeVisible();
      await expect(page.getByText('Something went wrong')).toHaveCount(0);
    }
  }
  // Radarr has movies without files: one is unmonitored, then found in the other list.
  const row = page.getByRole('main').getByRole('listitem').first();
  const button = row.getByRole('button', { name: /^Stop monitoring / });
  const name = (await button.getAttribute('aria-label'))!.replace('Stop monitoring ', '');
  await button.click();
  await page.getByRole('checkbox', { name: 'Monitored' }).uncheck();
  await page.getByRole('button', { name: `Monitor ${name}` }).click();
  await expect(page.getByRole('button', { name: `Monitor ${name}` })).toHaveCount(0);
});

test('titles and collections are edited on the instances', async () => {
  const done = page.getByText('✓ Request sent.');
  for (const [instance, title] of [
    ['Sonarr v4', 'The Twilight Zone'],
    ['Sonarr v5', 'The Twilight Zone'],
    ['Radarr', 'Night of the Living Dead'],
  ] as const) {
    await page.goto('/library');
    const card = page.getByRole('listitem', { name: title, exact: true });
    await card.getByRole('link', { name: instance, exact: true }).click();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    const form = page.getByRole('form', { name: 'Edit' });
    const path = form.getByRole('textbox', { name: 'Folder path' });
    const before = await path.inputValue();
    // Moved by hand, then back under the root folder, which names it again.
    await path.fill(`${before} moved`);
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(done).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(path).toHaveValue(`${before} moved`);
    await form.getByRole('combobox', { name: 'Move to root folder' }).selectOption('/media');
    await form.getByRole('button', { name: 'Save' }).click();
    await expect(done).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(path).toHaveValue(before);
  }

  await page.goto('/collections');
  const section = page.getByRole('region', { name: 'Radarr', exact: true });
  const collection = section.locator('details').first();
  await collection.locator('summary').click();
  await collection.getByRole('checkbox').check();
  const form = section.getByRole('form', { name: 'Edit selected' });
  for (const [value, shown] of [
    ['yes', '● Monitored'],
    ['no', '○ Not monitored'],
  ] as const) {
    await form.getByRole('combobox', { name: 'Monitor collection' }).selectOption(value);
    await form.getByRole('button', { name: /^Edit selected/ }).click();
    await expect(collection.locator('summary')).toContainText(shown);
  }
  await section.getByRole('button', { name: 'Refresh collections' }).click();
  await expect(section.getByText('✓ Request sent.').first()).toBeVisible();
});

test('commands of every instance are followed in real time', async () => {
  const seen = await page.evaluate(async (targets) => {
    const socket = new WebSocket(`ws://${window.location.host}/api/events`);
    const waiting = new Set(targets.map((target) => target.id));
    const done = new Promise<void>((resolve) => {
      socket.onmessage = (event) => {
        const message = JSON.parse(event.data as string);
        if (message.name === 'command') waiting.delete(message.instanceId);
        if (waiting.size === 0) resolve();
      };
    });
    await new Promise((resolve) => (socket.onopen = resolve));
    for (const target of targets) {
      await fetch(`/api/instances/${target.id}/api/${target.api}/command`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Backup' }),
      });
    }
    await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 30_000))]);
    socket.close();
    return [...waiting];
  }, instances);
  expect(seen).toEqual([]);
});

test('the added titles are deleted, keeping the files', async () => {
  for (const [term, instance, title] of [
    ['bonanza', 'Sonarr v4', 'Bonanza'],
    ['bonanza', 'Sonarr v5', 'Bonanza'],
    ['nosferatu 1922', 'Radarr', 'Nosferatu'],
  ] as const) {
    await page.goto(`/add?term=${encodeURIComponent(term)}`);
    const result = page.getByRole('listitem', { name: title, exact: true }).first();
    await result.getByRole('link', { name: `✓ In ${instance}`, exact: true }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Confirm deletion' }).click();
    await expect(page).toHaveURL(/\/library/, { timeout: 30_000 });
  }
});

test('a release is searched by hand and grabbed, without the indexer key', async () => {
  for (const [instance, title, button] of [
    ['Sonarr v4', 'The Twilight Zone', /^Interactive search of episode 1$/],
    ['Sonarr v5', 'The Twilight Zone', /^Interactive search of episode 1$/],
    ['Radarr', 'Night of the Living Dead', /^Interactive search$/],
  ] as const) {
    await page.goto('/library');
    const card = page.getByRole('listitem', { name: title, exact: true });
    // The same title is on two instances of an application: take the right one.
    await card.getByRole('link', { name: instance, exact: true }).click();
    const answers: string[] = [];
    const listen = async (response: { url: () => string; text: () => Promise<string> }) => {
      if (response.url().includes('/release')) answers.push(await response.text());
    };
    page.on('response', listen);
    await page.getByRole('button', { name: button }).first().click();
    const dialog = page.getByRole('dialog');
    const grab = dialog.getByRole('button', { name: /^Download .*DEMO$/ }).first();
    await expect(grab).toBeVisible({ timeout: 30_000 });
    // Only a release the application cannot map asks to confirm.
    const accept = (question: { accept: () => Promise<void> }) => void question.accept();
    page.once('dialog', accept);
    await grab.click();
    await expect(dialog.getByText('✓ Request sent.')).toBeVisible({ timeout: 30_000 });
    page.off('dialog', accept);
    expect(answers.join()).not.toContain('not-a-real-indexer-key');
    page.off('response', listen);
  }
});

test('files are corrected, renamed and deleted', async () => {
  for (const [instance, title] of [
    ['Sonarr v4', 'The Twilight Zone'],
    ['Sonarr v5', 'The Twilight Zone'],
    ['Radarr', 'Metropolis'],
  ] as const) {
    await page.goto('/library');
    const card = page.getByRole('listitem', { name: title, exact: true });
    await card.getByRole('link', { name: instance, exact: true }).click();
    const dialog = page.getByRole('dialog');
    const close = () => dialog.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('button', { name: 'Manage files' }).click();
    await dialog.getByRole('checkbox').first().check();
    await dialog.getByRole('combobox', { name: 'Quality' }).selectOption({ label: 'WEBDL-720p' });
    await dialog.getByRole('textbox', { name: 'Release group' }).fill('LIVE');
    await dialog.getByRole('button', { name: 'Change selected (1)' }).click();
    await expect(dialog.getByRole('cell', { name: 'LIVE', exact: true })).toBeVisible();
    await expect(dialog.getByRole('cell', { name: 'WEBDL-720p' })).toBeVisible();
    await close();

    await page.getByRole('button', { name: 'Rename files' }).click();
    await dialog.getByRole('button', { name: 'Rename' }).click();
    await expect(dialog.getByText('✓ Request sent.')).toBeVisible();
    await close();
    // The files take their new name in the background.
    await expect(async () => {
      await page.getByRole('button', { name: 'Rename files' }).click();
      await expect(dialog.getByText(/already named/)).toBeVisible({ timeout: 2_000 });
    }).toPass();
    await close();

    await page.getByRole('button', { name: 'Manage files' }).click();
    await dialog.getByRole('checkbox').first().check();
    page.once('dialog', (question) => question.accept());
    await dialog.getByRole('button', { name: 'Delete selected' }).click();
    await expect(dialog.getByText('There is no file.')).toBeVisible();
    await close();
  }
});

// The titles that the import brought in are removed again, keeping their folders.
test('several titles are changed and deleted at once', async () => {
  const done = page.getByText('✓ Request sent.');
  for (const [instance, title] of [
    ['Sonarr v4', 'The Andy Griffith Show'],
    ['Sonarr v5', 'The Andy Griffith Show'],
    ['Radarr', 'Sherlock Jr.'],
  ] as const) {
    await page.goto('/library/edit');
    await page.getByRole('combobox', { name: 'Instance' }).selectOption({ label: instance });
    const box = page.getByRole('checkbox', { name: title, exact: true });
    await box.check();
    const row = page.getByRole('row').filter({ has: box });
    const form = page.getByRole('form', { name: 'Edit selected' });
    await form.getByRole('combobox', { name: 'Quality profile' }).selectOption({ label: 'SD' });
    await form.getByRole('combobox', { name: 'Monitoring' }).selectOption('true');
    await form.getByRole('button', { name: 'Change selected (1)' }).click();
    await expect(row.getByRole('cell', { name: 'SD', exact: true })).toBeVisible();
    await expect(row).toContainText('● Monitored');
    if (instance !== 'Radarr') {
      await page.getByRole('combobox', { name: 'Season monitoring' }).selectOption('none');
      await page.getByRole('button', { name: 'Apply' }).click();
      await expect(done).toBeVisible();
      await expect(row).toContainText('○ Not monitored');
    }
    await page.getByRole('button', { name: 'Update selected' }).click();
    await expect(done).toBeVisible();
    page.once('dialog', (question) => question.accept());
    await page.getByRole('button', { name: 'Rename the files of the selected' }).click();
    await expect(done).toBeVisible();
    page.once('dialog', (question) => question.accept());
    await page.getByRole('button', { name: 'Delete selected' }).click();
    await expect(box).toHaveCount(0);
  }
});

test('one iCal feed joins the feeds of every instance', async () => {
  const { token } = await (
    await page.request.post('/api/calendar-feed', {
      headers: { Origin: new URL(page.url()).origin },
    })
  ).json();
  // The titles are old: look far enough back to find their episodes.
  const response = await page.request.get(
    `/feed/calendar.ics?token=${token}&pastDays=30000&unmonitored=true`,
  );
  expect(response.status()).toBe(200);
  const calendar = await response.text();
  for (const instance of ['sonarr-v4', 'radarr']) {
    expect(calendar).toContain(`UID:${instance}-`);
  }
  expect(calendar).toContain('The Twilight Zone');
  expect(calendar).toContain('Night of the Living Dead');
});
