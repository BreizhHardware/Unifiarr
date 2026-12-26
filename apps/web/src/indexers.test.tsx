import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { reasons } from './indexers';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = [status: number, body: unknown] | unknown;
type Sent = [method: string, route: string, body: unknown];

const prowlarr = {
  id: 'p',
  name: 'Prowlarr',
  type: 'prowlarr',
  reachable: true,
  apiVersion: 'v1',
  realtime: true,
  issues: [],
};

const indexer = {
  id: 1,
  name: 'Alpha',
  enable: true,
  protocol: 'torrent',
  privacy: 'private',
  priority: 25,
  appProfileId: 1,
  tags: [3],
  redirect: false,
  supportsRedirect: true,
  implementationName: 'Demo',
  indexerUrls: ['https://a.invalid/', ''],
  capabilities: {
    categories: [{ id: 2000, name: 'Movies', subCategories: [{ id: 2040, name: 'HD' }] }],
  },
  fields: [
    { name: 'baseUrl', type: 'select', value: 'https://a.invalid/' },
    { name: 'password', label: 'Password', type: 'password', value: '********' },
    { name: 'seeders', label: 'Seeders', type: 'number', value: 1, advanced: true },
    { name: 'flag', label: 'Flag', type: 'checkbox', value: false, helpText: 'A <b>flag</b>' },
    { name: 'about', label: 'About', type: 'info', value: '<p>Text</p>' },
    {
      name: 'sort',
      label: 'Sort',
      type: 'select',
      value: 0,
      selectOptions: [{ value: 0, name: 'Date' }],
    },
  ],
};

const release = {
  guid: 'g1',
  indexerId: 1,
  indexer: 'Alpha',
  title: 'Some.Release',
  size: 5,
  age: 2,
  protocol: 'torrent',
  categories: [{ id: 2000, name: 'Movies' }],
};

const entry = (id: number, data: object, successful = true) => ({
  id,
  indexerId: 1,
  date: '2030-01-01T00:00:00Z',
  eventType: successful ? 'indexerQuery' : 'other',
  successful,
  data,
});

function open(path: string, page: (route: string, method: string) => Reply, list = [prowlarr]) {
  stubBrowser(path);
  const sent: Sent[] = [];
  const read: string[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances: list });
    const short = route.replace('instances/p/api/v1/', '');
    const method = init?.method ?? 'GET';
    if (init) sent.push([method, short, init.body ? JSON.parse(init.body as string) : undefined]);
    else read.push(short);
    const found = page(short, method);
    if (found === undefined) return answer({ error: 'upstream_failed' }, 502);
    if (Array.isArray(found) && typeof found[0] === 'number') {
      return answer(found[1], found[0]);
    }
    return answer(found);
  });
  render(<App />);
  return { sent, read };
}

const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const choose = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
const pick = (name: string, values: string[]) => {
  const list = screen.getByRole<HTMLSelectElement>('listbox', { name });
  for (const option of list.options) option.selected = values.includes(option.value);
  fireEvent.change(list);
};

const references: Record<string, unknown> = {
  indexer: [indexer, { ...indexer, id: 2, name: 'Beta', enable: false, tags: [] }],
  indexerstatus: [],
  appprofile: [{ id: 1, name: 'Standard' }],
  tag: [{ id: 3, label: 'demo' }],
  'indexer/categories': [{ id: 2000, name: 'Movies', subCategories: [{ id: 2040, name: 'HD' }] }],
};

describe('indexers', () => {
  it('lists, tests, edits, clones and deletes indexers', async () => {
    let refused = true;
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const { sent } = open('/indexers', (route, method) => {
      if (route === 'indexer/testall') {
        if (refused) return [400, [{ id: 2, validationFailures: [{}] }]];
        return [{ id: 1, validationFailures: [] }];
      }
      if (route === 'indexer/test') {
        return refused ? [400, [{ errorMessage: 'Bad key' }]] : {};
      }
      if (route === 'indexerstatus') {
        return [{ indexerId: 2, disabledTill: '2030-01-01T00:00:00Z' }];
      }
      if (route.startsWith('history/indexer')) {
        return [entry(1, { query: 'words' }), entry(2, { grabTitle: 'Got' }, false)];
      }
      if (method !== 'GET') return {};
      return references[route];
    });

    expect(await screen.findByText(/Failing until/)).toBeTruthy();
    await click('Test all');
    expect(await screen.findByText('✗ Failed: Beta')).toBeTruthy();
    refused = false;
    await click('Test all');
    expect(await screen.findByText('✓ The test passed.')).toBeTruthy();
    await click('Sync to applications');
    await screen.findByText('✓ Request sent.');

    await click('Details of Alpha');
    let dialog = within(screen.getByRole('dialog'));
    expect(await dialog.findByText(/words/)).toBeTruthy();
    expect(dialog.getByText(/Got/)).toBeTruthy();
    await click('Close').catch(() => {});
    fireEvent(screen.getByRole('dialog'), new Event('close'));

    refused = true;
    await click('Edit Alpha');
    await screen.findByRole('textbox', { name: 'Name' });
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show advanced settings' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Seeders' }), {
      target: { value: '' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Flag/ }));
    dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Test' }));
    expect(await screen.findByText('✗ Bad key')).toBeTruthy();
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const saved = sent.find(([method, route]) => method === 'PUT' && route === 'indexer/1')![2] as {
      fields: { name: string; value: unknown }[];
      tags: number[];
    };
    expect(saved.tags).toEqual([3]);
    expect(saved.fields.map((field) => field.value)).toEqual([
      'https://a.invalid/',
      '********',
      undefined,
      true,
      '<p>Text</p>',
      0,
    ]);

    await click('Clone Alpha');
    const password = await screen.findByLabelText<HTMLInputElement>('Password');
    expect(password.value).toBe('');
    fireEvent(screen.getByRole('dialog'), new Event('close'));

    await click('Delete Alpha');
    expect(sent.some(([method]) => method === 'DELETE')).toBe(false);
    confirm.mockReturnValue(true);
    await click('Delete Alpha');
    await waitFor(() => expect(sent.at(-1)).toEqual(['DELETE', 'indexer/1', undefined]));

    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Beta' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Beta' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Beta' }));
    await click('Delete selected (1)');
    await waitFor(() => expect(sent.at(-1)).toEqual(['DELETE', 'indexer/bulk', { ids: [2] }]));

    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Beta' }));
    await click('Edit selected (1)');
    await screen.findByRole('option', { name: 'demo' });
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await click('Edit selected (1)');
    dialog = within(screen.getByRole('dialog'));
    await dialog.findByRole('option', { name: 'demo' });
    await dialog.findByRole('option', { name: 'Standard' });
    choose('Enabled', 'true');
    choose('Apply tags', 'add');
    fireEvent.change(dialog.getByRole('spinbutton', { name: 'Priority' }), {
      target: { value: '5' },
    });
    pick('Tags', ['3']);
    fireEvent.click(dialog.getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sent.at(-1)).toEqual([
        'PUT',
        'indexer/bulk',
        { ids: [2], enable: true, priority: 5, tags: [3], applyTags: 'add' },
      ]),
    );
  });

  it('adds an indexer and reports failures', async () => {
    let broken = false;
    open('/indexers', (route, method) => {
      if (route === 'indexer/schema') {
        return [
          { ...indexer, id: 0, name: '', presets: [{ ...indexer, name: 'Ready' }] },
          { ...indexer, implementationName: 'Other', protocol: 'usenet', supportsRedirect: false },
        ];
      }
      if (route === 'indexer/testall') return broken ? [500, {}] : [];
      if (route === 'indexer') return method === 'GET' ? [] : undefined;
      return broken ? undefined : references[route];
    });
    expect(await screen.findByText('No indexer is configured yet.')).toBeTruthy();
    await click('Test all');
    expect(await screen.findByText(/✗ The request failed/)).toBeTruthy();
    broken = true;
    await click('Test all');
    broken = false;

    await click('Add an indexer');
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    expect(screen.queryByRole('dialog')).toBeNull();
    await click('Add an indexer');
    await click('Use the preset Ready');
    fireEvent(await screen.findByRole('dialog'), new Event('close'));
    await click('Add an indexer');
    await screen.findByRole('button', { name: 'Other' });
    fireEvent.change(screen.getByRole('textbox', { name: 'Filter by name' }), {
      target: { value: 'oth' },
    });
    choose('Protocol', 'usenet');
    choose('Privacy', 'private');
    await click('Other');
    await screen.findByRole('textbox', { name: 'Name' });
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('✗ The request failed. Check the server logs.')).toBeTruthy();
  });

  it('filters the statistics', async () => {
    const { read } = open('/indexers/stats', (route) => {
      if (route.startsWith('indexerstats')) {
        return route.includes('protocols=usenet')
          ? { indexers: [], userAgents: [], hosts: [] }
          : {
              indexers: [
                { indexerName: 'Alpha', numberOfQueries: 3, numberOfFailedQueries: 1 },
                { indexerName: 'Beta', numberOfQueries: 8, averageResponseTime: 20 },
              ],
              userAgents: [{ userAgent: '', numberOfQueries: 2 }],
              hosts: [{ host: 'box' }],
            };
      }
      return references[route];
    });
    expect(await screen.findByRole('cell', { name: 'box' })).toBeTruthy();
    await screen.findByRole('option', { name: 'demo' });
    expect(screen.getByTitle('Search: 8')).toBeTruthy();
    expect(screen.getByTitle('33.3 %')).toBeTruthy();
    expect(screen.getByText('Other')).toBeTruthy();
    choose('Period', '7');
    choose('Indexer', '1');
    choose('Tag', 'demo');
    choose('Protocol', 'usenet');
    expect((await screen.findAllByText('Nothing to show.')).length).toBe(3);
    expect(read.at(-1)).toMatch(/startDate=.*protocols=usenet&indexers=1&tags=demo/);
  });

  it('searches and downloads releases', async () => {
    let refused = false;
    const { sent, read } = open('/indexers/search', (route, method) => {
      if (route.startsWith('search?')) {
        if (route.includes('none')) return [];
        return [
          { ...release, downloadUrl: '/api/file', magnetUrl: '/api/magnet' },
          { ...release, guid: 'g2', title: 'Other', protocol: 'usenet', downloadUrl: '/api/nzb' },
        ];
      }
      if (route.startsWith('search') && method === 'POST') {
        return refused ? [500, { message: 'No client' }] : {};
      }
      return references[route];
    });
    const search = async (words: string) => {
      fireEvent.change(await screen.findByRole('textbox', { name: 'Search for' }), {
        target: { value: words },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Search' }));
    };
    await screen.findByRole('option', { name: 'Alpha' });
    await screen.findByRole('option', { name: 'HD' });
    pick('Indexers', ['1']);
    pick('Categories', ['2040']);
    await search('film');
    await click('Download Some.Release');
    await screen.findByText('✓ Request sent.');
    const file = screen.getByRole('link', { name: 'Save the file of Some.Release' });
    expect(file.getAttribute('download')).toBe('Some.Release.torrent');
    expect(screen.getByRole('link', { name: 'Magnet link of Some.Release' })).toBeTruthy();
    expect(read).toContain('search?query=film&type=search&indexerIds=1&categories=2040&limit=100');
    expect(sent.at(-1)).toEqual(['POST', 'search', { guid: 'g1', indexerId: 1 }]);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Other' }));
    await click('Download selected (1)');
    await waitFor(() =>
      expect(sent.at(-1)).toEqual(['POST', 'search/bulk', [{ guid: 'g2', indexerId: 1 }]]),
    );
    refused = true;
    await click('Download Some.Release');
    expect(await screen.findByText('No client')).toBeTruthy();
    await search('none');
    expect(await screen.findByText('No release was found.')).toBeTruthy();
  });

  it('shows the history, filters it, searches again and clears it', async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const { sent } = open('/indexers/history', (route, method) => {
      if (route.startsWith('history?')) {
        return {
          totalRecords: 30,
          records: [
            entry(1, { query: 'words', queryType: 'movie', source: 'Radarr' }),
            entry(2, { query: 'again', queryType: 'odd' }),
            entry(3, { grabTitle: 'Got' }, false),
            entry(4, {}),
          ],
        };
      }
      if (method === 'POST') return {};
      return references[route];
    });
    const link = await screen.findByRole('link', { name: 'Search again for words' });
    expect(link.getAttribute('href')).toBe('/indexers/search?query=words&type=movie');
    await click('Next ›');
    await screen.findByText('Page 2 of 2');
    await click('Clear the history');
    expect(sent).toHaveLength(0);
    confirm.mockReturnValue(true);
    await click('Clear the history');
    await waitFor(() => expect(sent).toEqual([['POST', 'command', { name: 'ClearHistory' }]]));
    await screen.findByRole('option', { name: 'Alpha' });
    choose('Event', '1');
    choose('Outcome', 'false');
    choose('Indexer', '1');
    fireEvent.click(await screen.findByRole('link', { name: 'Search again for again' }));
    expect(window.location.search).toBe('?query=again&type=search');
  });

  it('says when Prowlarr cannot be read', async () => {
    for (const path of ['/indexers', '/indexers/stats', '/indexers/history']) {
      open(path, () => undefined);
      expect(await screen.findByRole('alert')).toBeTruthy();
      cleanup();
    }
    open('/indexers/search?query=x', () => undefined);
    expect(await screen.findByRole('alert')).toBeTruthy();
    cleanup();
    open('/indexers', () => ({}), []);
    expect(await screen.findByText('No instance is configured.')).toBeTruthy();
    cleanup();
    open('/indexers', () => ({}), [{ ...prowlarr, apiVersion: undefined as never }]);
    expect(await screen.findByText(/unavailable|cannot/i)).toBeTruthy();
    expect(reasons(new Error('x'))).toEqual([]);
  });
});
