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

type Sent = [method: string, path: string, body: unknown];

function open(list: object[] | undefined, page: (route: string) => unknown) {
  stubBrowser('/wanted');
  const sent: Sent[] = [];
  const read: string[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (init) {
      sent.push([init.method!, route, JSON.parse(init.body as string)]);
      return answer({});
    }
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances: list });
    read.push(route);
    const found = page(route);
    return found ? answer(found) : answer({ error: 'upstream_failed' }, 502);
  });
  render(<App />);
  return { sent, read };
}

const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const choose = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
const episode = {
  id: 7,
  title: 'Pilot',
  monitored: true,
  seriesId: 2,
  seasonNumber: 1,
  episodeNumber: 3,
  airDateUtc: '2026-01-02T00:00:00Z',
  series: { title: 'Show' },
};
const movie = { id: 4, title: 'Film', year: 2001, monitored: false };

describe('wanted', () => {
  it('searches and monitors episodes, page by page', async () => {
    const { sent, read } = open([instance('tv', 'TV', 'sonarr', 'v5')], () => ({
      totalRecords: 45,
      records: [episode],
    }));
    const label = 'Select Show · 1x03 · Pilot';
    const box = await screen.findByRole('checkbox', { name: label });
    expect(read[0]).toContain('instances/tv/api/v5/wanted/missing?page=1');
    expect(read[0]).toContain('includeSubresources=series');
    fireEvent.click(box);
    fireEvent.click(box);
    fireEvent.click(box);
    await click('Search selected (1)');
    await click('Search all');
    await click('Stop monitoring Show · 1x03 · Pilot');
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent.map((request) => request[2])).toEqual([
      { name: 'EpisodeSearch', episodeIds: [7] },
      { name: 'MissingEpisodeSearch' },
      { episodeIds: [7], monitored: false },
    ]);
    await click('Next ›');
    await screen.findByText('Page 2 of 3');
    await click('‹ Previous');
    await screen.findByText('Page 1 of 3');
  });

  it('lists the movies of each instance below the cutoff or unmonitored', async () => {
    const { sent, read } = open(
      [instance('tv', 'TV', 'sonarr'), instance('hd', 'HD', 'radarr')],
      (route) => ({
        totalRecords: route.includes('cutoff') ? 1 : 0,
        records: route.includes('cutoff') ? [movie] : [],
      }),
    );
    expect(await screen.findByText('Nothing found.')).toBeTruthy();
    expect(read[0]).toContain('includeSeries=true');
    choose('Instance', 'hd');
    choose('List', 'cutoff');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Monitored' }));
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select Film (2001)' }));
    await click('Search selected (1)');
    await click('Search all');
    await click('Monitor Film (2001)');
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent.map((request) => request[2])).toEqual([
      { name: 'MoviesSearch', movieIds: [4] },
      { name: 'CutoffUnmetMoviesSearch' },
      { movieIds: [4], monitored: true },
    ]);
    expect(read.at(-1)).toContain('monitored=false');
  });

  it('says when nothing can be read', async () => {
    open([instance('hd', 'HD', 'radarr')], () => undefined);
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    cleanup();
    open([], () => undefined);
    expect(await screen.findByText(/No instance/)).toBeTruthy();
  });
});
