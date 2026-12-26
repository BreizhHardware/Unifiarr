import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

const instance = (id: string, name: string, type: string) => ({
  id,
  name,
  type,
  reachable: true,
  apiVersion: 'v3',
  realtime: true,
  issues: [],
});
const instances = [
  instance('tv', 'TV', 'sonarr'),
  instance('hd', 'HD', 'radarr'),
  instance('uhd', 'UHD', 'radarr'),
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

type Sent = [method: string, path: string, body: unknown];

// The longest matching prefix answers a read; writes are recorded.
function open(path: string, reads: Record<string, unknown>, list = instances) {
  stubBrowser(path);
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (init) {
      sent.push([init.method!, route, init.body && JSON.parse(init.body as string)]);
      return answer({ id: 12 });
    }
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances: list });
    const key = Object.keys(reads)
      .filter((name) => route.startsWith(name))
      .sort((a, b) => b.length - a.length)[0];
    if (!key) return answer({ error: 'upstream_failed' }, 502);
    return answer(reads[key]);
  });
  render(<App />);
  return sent;
}

const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });

const found = (type: string, externalId: number, title: string, values: object = {}) => ({
  key: `${type}:${externalId}`,
  type,
  externalId,
  title,
  year: 2001,
  overview: '',
  copies: [],
  ...values,
});
const results = {
  results: [
    found('series', 5, 'Show', { poster: '/api/p.jpg' }),
    found('movie', 9, 'Film', { year: 0, copies: [{ instanceId: 'hd', id: 3 }] }),
  ],
  unavailable: [{ instanceId: 'uhd' }],
};
const reads = (kind: string, instanceId: string, lookup: object[]) => ({
  'unified/search': results,
  [`instances/${instanceId}/api/v3/qualityprofile`]: [{ id: 4, name: 'HD' }],
  [`instances/${instanceId}/api/v3/rootfolder`]: [{ id: 1, path: '/media' }],
  [`instances/${instanceId}/api/v3/tag`]: [{ id: 2, label: 'kids' }],
  [`instances/${instanceId}/api/v3/${kind}/lookup`]: lookup,
});

describe('adding', () => {
  it('searches, then adds a series to the chosen instance', async () => {
    const seasonTypes = [
      { type: 'dvd', name: 'DVD' },
      { type: 'official', name: 'Aired' },
    ];
    const sent = open('/add', reads('series', 'tv', [{ tvdbId: 5, title: 'Show', seasonTypes }]));
    fireEvent.change(
      await screen.findByRole('searchbox', { name: 'Search for a series or a movie' }),
      { target: { value: ' show ' } },
    );
    await click('Search');
    expect(await screen.findByText(/UHD/, { selector: 'p[role="alert"]' })).toBeTruthy();
    expect(screen.getByRole('link', { name: '✓ In HD' }).getAttribute('href')).toBe('/movie/hd/3');
    await click('+ TV');
    await click('+ TV');
    await click('+ TV');
    await screen.findByRole('form', { name: 'Add to TV' });
    choose('Monitor', 'future');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Start a search' }));
    await click('Add to TV');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([
      'POST',
      'instances/tv/api/v3/series',
      {
        tvdbId: 5,
        title: 'Show',
        qualityProfileId: 4,
        rootFolderPath: '/media',
        tags: [],
        seasonTypes,
        monitored: true,
        seriesType: 'standard',
        seasonFolder: true,
        addOptions: { monitor: 'future', searchForMissingEpisodes: true },
      },
    ]);
  });

  it('adds a movie, and reports one the instance does not find', async () => {
    // Without a season order, as Sonarr v4 answers.
    open('/add?term=show', reads('series', 'tv', [{ tvdbId: 5 }]));
    await click('+ TV');
    await screen.findByRole('form', { name: 'Add to TV' });
    expect(screen.queryByRole('combobox', { name: 'Season order' })).toBeNull();
    cleanup();

    const sent = open('/add?term=film', reads('movie', 'uhd', [{ tmdbId: 9 }]));
    await click('+ UHD');
    await screen.findByRole('form', { name: 'Add to UHD' });
    choose('Monitor', 'none');
    await click('Add to UHD');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]![2]).toMatchObject({
      tmdbId: 9,
      monitored: false,
      minimumAvailability: 'released',
      addOptions: { monitor: 'none', searchForMovie: false },
    });

    cleanup();
    open('/add?term=film', reads('movie', 'uhd', []));
    await click('+ UHD');
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();

    cleanup();
    open('/add?term=film', {
      ...reads('movie', 'uhd', [{ tmdbId: 9 }]),
      'instances/uhd/api/v3/rootfolder': [],
    });
    await click('+ UHD');
    expect(await screen.findByText(/Add a root folder/)).toBeTruthy();
  });

  it('reports an add that the instance refuses', async () => {
    open('/add?term=film', reads('movie', 'uhd', [{ tmdbId: 9 }]));
    await click('+ UHD');
    const form = await screen.findByRole('form', { name: 'Add to UHD' });
    vi.stubGlobal('fetch', () => answer({ error: 'upstream_failed' }, 502));
    fireEvent.submit(form);
    expect(await screen.findByText(/The request failed/)).toBeTruthy();
  });

  it('reports failures and empty answers', async () => {
    open('/add?term=x', {});
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    cleanup();
    open('/add?term=x', { 'unified/search': { results: [], unavailable: [] } });
    expect(await screen.findByText('Nothing found.')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search for a series or a movie' }), {
      target: { value: '' },
    });
    await click('Search');
    await waitFor(() => expect(screen.queryByText('Nothing found.')).toBeNull());
    cleanup();
    open('/add?term=x', { 'unified/search': results });
    await click('+ TV');
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  });
});

describe('root folders', () => {
  const listing = (parent: string | undefined, ...names: string[]) => ({
    parent,
    directories: names.map((name) => ({ name, path: `/${name}/` })),
  });

  it('lists, browses, adds and removes folders after a confirmation', async () => {
    const sent = open(
      '/settings',
      {
        'instances/tv/api/v3/rootfolder': [
          { id: 1, path: '/tv', freeSpace: 2048 },
          { id: 2, path: '/gone', accessible: false },
          { id: 3, path: '/new' },
        ],
        'instances/tv/api/v3/filesystem?path=%2F&': listing(undefined, 'media'),
        'instances/tv/api/v3/filesystem?path=%2Fmedia%2F&': listing('', 'tv'),
      },
      instances.slice(0, 1),
    );
    expect(await screen.findByText(/\/tv · 2/)).toBeTruthy();
    expect(screen.getByText(/✗ Not accessible/)).toBeTruthy();

    await click('Browse');
    await click('media');
    const path = screen.getByRole<HTMLInputElement>('textbox', { name: 'Folder path' });
    expect(path.value).toBe('/media/');
    await screen.findByRole('button', { name: 'tv' });
    await click('↑ Parent folder');
    expect(path.value).toBe('/');
    fireEvent.change(path, { target: { value: '/media/tv' } });
    await click('Add root folder');
    await waitFor(() => expect(sent).toHaveLength(1));

    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await click('Remove the folder /tv');
    expect(sent).toHaveLength(1);
    confirm.mockReturnValue(true);
    await click('Remove the folder /tv');
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent).toEqual([
      ['POST', 'instances/tv/api/v3/rootfolder', { path: '/media/tv' }],
      ['DELETE', 'instances/tv/api/v3/rootfolder/1', undefined],
    ]);
    await click('Browse');
  });

  it('says when folders cannot be read or there is no instance', async () => {
    open('/settings', {}, instances.slice(0, 1));
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Browse' }));
    await waitFor(() => expect(screen.getAllByText(/Something went wrong/)).toHaveLength(2));
    cleanup();
    open('/settings', {}, []);
    expect(await screen.findByText(/No instance/)).toBeTruthy();
  });
});
