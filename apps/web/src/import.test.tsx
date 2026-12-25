import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

const instance = (id: string, name: string, type: string, apiVersion = 'v3') => ({
  id,
  name,
  type,
  reachable: true,
  apiVersion,
  realtime: true,
  issues: [],
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

type Sent = [path: string, body: unknown];

function open(path: string, list: object[], reads: Record<string, unknown>) {
  stubBrowser(path);
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (init) {
      sent.push([route, JSON.parse(init.body as string)]);
      return answer([]);
    }
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances: list });
    return route in reads ? answer(reads[route]) : answer({ error: 'upstream_failed' }, 502);
  });
  render(<App />);
  return sent;
}

const folder = (name: string) => ({ name, path: `/m/${name}` });
const tick = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }));
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Import selected' }));

describe('library import', () => {
  it('imports the chosen folders with their matches, once per title', async () => {
    const base = 'instances/tv/api/v5';
    const lookup = (name: string) => `${base}/series/lookup?term=${name}`;
    const match = {
      tvdbId: 1,
      title: 'Show',
      year: 2000,
      seasonTypes: [{ type: 'dvd', name: 'DVD' }],
    };
    const sent = open('/import/tv/1', [instance('tv', 'TV', 'sonarr', 'v5')], {
      [`${base}/rootfolder/1`]: {
        id: 1,
        path: '/m',
        unmappedFolders: ['a', 'b', 'held', 'gone'].map(folder),
      },
      [`${base}/qualityprofile`]: [{ id: 3, name: 'HD' }],
      [lookup('a')]: [{ id: 9, tvdbId: 7, title: 'Held' }, match],
      [lookup('b')]: [{ ...match, year: 0 }],
      [lookup('held')]: [{ id: 9, title: 'Held' }],
    });
    expect(await screen.findByRole('combobox', { name: 'Match for a' })).toBeTruthy();
    expect(await screen.findByText('No match found.')).toBeTruthy();
    expect(screen.getByText(/Something went wrong/)).toBeTruthy();
    submit();
    expect(sent).toHaveLength(0);
    tick('a');
    tick('b');
    submit();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([
      `${base}/series/import`,
      [
        {
          ...match,
          qualityProfileId: 3,
          monitored: true,
          seriesType: 'standard',
          seasonFolder: true,
          seasonType: 'dvd',
          addOptions: { monitor: 'all', searchForMissingEpisodes: false },
          path: '/m/a',
        },
      ],
    ]);
  });

  it('shows the folders of a movie instance a page at a time', async () => {
    const base = 'instances/hd/api/v3';
    open('/import/hd/1', [instance('hd', 'HD', 'radarr')], {
      [`${base}/rootfolder/1`]: {
        id: 1,
        path: '/m',
        unmappedFolders: Array.from({ length: 21 }, (_, index) => folder(`f${index}`)),
      },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(screen.getByRole('checkbox', { name: 'f20' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('says when there is nothing to import, or nothing to read', async () => {
    const list = [instance('hd', 'HD', 'radarr')];
    open('/import/hd/1', list, { 'instances/hd/api/v3/rootfolder/1': { id: 1, path: '/m' } });
    expect(await screen.findByText(/already in the library/)).toBeTruthy();
    cleanup();
    open('/import/hd/2', list, {});
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    cleanup();
    open('/import/none/1', list, {});
    expect(await screen.findByText(/No instance/)).toBeTruthy();
  });
});
