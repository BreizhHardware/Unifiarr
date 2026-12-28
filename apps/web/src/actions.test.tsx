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
const instances = [instance('tv', 'TV', 'sonarr'), instance('hd', 'HD', 'radarr')];

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

type Sent = [method: string, path: string, body: unknown];

// Reads are answered from the table; writes are recorded, and may be made to fail.
function open(path: string, reads: Record<string, unknown>, failing = () => false) {
  stubBrowser(path);
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (init) {
      sent.push([init.method!, route, JSON.parse(init.body as string)]);
      return failing() ? answer({ error: 'upstream_failed' }, 502) : answer({});
    }
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances });
    const key = Object.keys(reads).find((name) => route.startsWith(name));
    return answer(key ? reads[key] : []);
  });
  render(<App />);
  return sent;
}

const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const done = () => screen.findByText('✓ Request sent.');

describe('series actions', () => {
  const series = {
    title: 'Alpha',
    monitored: true,
    seasons: [
      { seasonNumber: 1, monitored: true },
      { seasonNumber: 2, monitored: false },
    ],
  };
  const reads = {
    'instances/tv/api/v3/series/4': series,
    'instances/tv/api/v3/episode?': [
      { id: 7, seasonNumber: 1, episodeNumber: 1, monitored: true, hasFile: false },
      { id: 8, seasonNumber: 0, episodeNumber: 2, monitored: false, hasFile: false },
    ],
  };
  const base = 'instances/tv/api/v3';

  it('changes the monitoring of the series, a season and an episode', async () => {
    const sent = open('/series/tv/4', reads);
    await click('Stop monitoring');
    await done();
    expect(sent.at(-1)).toEqual(['PUT', `${base}/series/4`, { ...series, monitored: false }]);

    await click('Stop monitoring season 1');
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent.at(-1)![2]).toEqual({
      ...series,
      seasons: [{ seasonNumber: 1, monitored: false }, series.seasons[1]],
    });

    await click('Stop monitoring episode 1');
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent.at(-1)).toEqual([
      'PUT',
      `${base}/episode/monitor`,
      { episodeIds: [7], monitored: false },
    ]);
    await click('Monitor episode 2');
    await waitFor(() => expect(sent).toHaveLength(4));
  });

  it('runs the commands and reports a refusal', async () => {
    let failing = false;
    const sent = open('/series/tv/4', reads, () => failing);
    await click('Refresh and scan');
    await click('Search monitored');
    await click('Search for episode 1');
    fireEvent.click((await screen.findAllByRole('button', { name: 'Search this season' }))[0]!);
    await waitFor(() => expect(sent).toHaveLength(4));
    expect(sent.map((request) => request[2])).toEqual([
      { name: 'RefreshSeries', seriesIds: [4] },
      { name: 'SeriesSearch', seriesId: 4 },
      { name: 'EpisodeSearch', episodeIds: [7] },
      { name: 'SeasonSearch', seriesId: 4, seasonNumber: 1 },
    ]);
    failing = true;
    await click('Refresh and scan');
    expect(await screen.findByText(/The request failed/)).toBeTruthy();
  });
});

describe('movie actions', () => {
  it.each([
    [true, 'Stop monitoring'],
    [false, 'Monitor'],
  ])('toggles monitoring from %s and searches', async (monitored, button) => {
    const movie = { title: 'Beta', runtime: 1, monitored };
    const sent = open('/movie/hd/2', { 'instances/hd/api/v3/movie/2': movie });
    await click(button);
    await done();
    expect(sent.at(-1)![2]).toEqual({ ...movie, monitored: !monitored });
    await click('Refresh and scan');
    await click('Search this movie');
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent.at(-1)![2]).toEqual({ name: 'MoviesSearch', movieIds: [2] });
  });
});

describe('library and calendar actions', () => {
  it('synchronises the RSS feeds of every instance', async () => {
    const sent = open('/library', { 'unified/library': { titles: [], unavailable: [] } });
    await screen.findByRole('option', { name: 'HD' });
    await click('RSS sync');
    await done();
    expect(sent.map((request) => request[1])).toEqual([
      'instances/tv/api/v3/command',
      'instances/hd/api/v3/command',
    ]);
  });

  it('searches what is missing in view, per instance', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 2, 11, 12) });
    const holder = (instanceId: string, id: number, values: object = {}) => ({
      instanceId,
      id,
      titleId: 1,
      hasFile: false,
      monitored: true,
      ...values,
    });
    const entry = (key: string, type: string, date: string, holders: object[]) => ({
      key,
      type,
      date,
      title: key,
      release: 'digital',
      seasonNumber: 1,
      episodeNumber: 1,
      holders,
    });
    const sent = open('/calendar', {
      'unified/calendar': {
        entries: [
          entry('a', 'series', '2026-03-05T12:00:00Z', [holder('tv', 5)]),
          entry('b', 'movie', '2026-03-06T00:00:00Z', [holder('hd', 9)]),
          entry('c', 'movie', '2026-03-07T00:00:00Z', [holder('hd', 9)]),
          entry('d', 'movie', '2026-03-08T00:00:00Z', [holder('hd', 3, { hasFile: true })]),
          entry('e', 'movie', '2026-03-20T00:00:00Z', [holder('hd', 4)]),
        ],
        unavailable: [],
      },
    });
    await screen.findByRole('listitem', { name: '2026-03-05' });
    await screen.findByText('e');
    await click('Search missing');
    await done();
    expect(sent.map((request) => [request[1], request[2]])).toEqual([
      ['instances/tv/api/v3/command', { name: 'EpisodeSearch', episodeIds: [5] }],
      ['instances/hd/api/v3/command', { name: 'MoviesSearch', movieIds: [9] }],
    ]);
    await click('RSS sync');
    await waitFor(() => expect(sent).toHaveLength(4));
  });
});
