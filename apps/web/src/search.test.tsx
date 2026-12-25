import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

const instance = (id: string, type: string, apiVersion: string) => ({
  id,
  name: id,
  type,
  reachable: true,
  apiVersion,
  realtime: true,
  issues: [],
});
const instances = [
  instance('tv', 'sonarr', 'v3'),
  instance('next', 'sonarr', 'v5'),
  instance('hd', 'radarr', 'v3'),
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

const release = {
  guid: 'g',
  indexerId: 2,
  title: 'Show.S01E02',
  size: 1,
  age: 3,
  protocol: 'usenet',
};

function open(path: string, reads: Record<string, unknown>) {
  stubBrowser(path);
  const sent: unknown[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (init) {
      sent.push(JSON.parse(init.body as string));
      return answer({});
    }
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances });
    if (route in reads) return answer(reads[route]);
    return route.includes('/release') ? answer({ error: 'upstream_failed' }, 502) : answer([]);
  });
  render(<App />);
  return sent;
}

const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));

const episode = { id: 7, seasonNumber: 1, episodeNumber: 2, title: 'Two', episodeFileId: 0 };

describe('interactive search', () => {
  it('grabs a release of an episode on Sonarr v4, then closes', async () => {
    const sent = open('/series/tv/3', {
      'instances/tv/api/v3/series/3': { title: 'Show' },
      'instances/tv/api/v3/episode?seriesId=3': [episode],
      'instances/tv/api/v3/release?episodeId=7': [
        {
          ...release,
          indexer: 'Demo',
          quality: { quality: { name: 'HDTV-720p' } },
          languages: [{ name: 'English' }],
          seeders: 4,
          rejections: ['Too small'],
        },
      ],
    });
    await click('Interactive search of episode 2');
    expect(await screen.findByText('⚠ Too small')).toBeTruthy();
    expect(screen.getByText('↑ 4 ↓ 0')).toBeTruthy();
    await click('Download Show.S01E02');
    expect(await screen.findByText('✓ Request sent.')).toBeTruthy();
    expect(sent).toEqual([{ guid: 'g', indexerId: 2, episodeId: 7 }]);
    // jsdom does not close a dialog by itself.
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('reads Sonarr v5 releases and confirms one it cannot map', async () => {
    const sent = open('/series/next/3', {
      'instances/next/api/v5/series/3': { title: 'Show' },
      'instances/next/api/v5/episode?seriesId=3': [episode],
      'instances/next/api/v5/release?seriesId=3&seasonNumber=1': [
        {
          release,
          parsedInfo: { quality: { quality: { name: 'WEBDL-1080p' } } },
          decision: { rejections: [{ message: 'Unknown series' }] },
          downloadAllowed: false,
          customFormatScore: 10,
        },
      ],
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await click('Interactive search of season 1');
    expect(await screen.findByText('⚠ Unknown series')).toBeTruthy();
    expect(screen.getByText('WEBDL-1080p')).toBeTruthy();
    await click('Download Show.S01E02');
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    await click('Download Show.S01E02');
    await waitFor(() =>
      expect(sent).toEqual([
        { guid: 'g', indexerId: 2, searchInfo: { seriesId: 3, seasonNumber: 1 } },
      ]),
    );
  });

  it('says when a movie has no release or the search fails', async () => {
    open('/movie/hd/4', {
      'instances/hd/api/v3/movie/4': { title: 'Film', runtime: 1 },
      'instances/hd/api/v3/release?movieId=4': [],
    });
    await click('Interactive search');
    expect(await screen.findByText('No release was found.')).toBeTruthy();
    cleanup();
    open('/movie/hd/5', { 'instances/hd/api/v3/movie/5': { title: 'Film', runtime: 1 } });
    await click('Interactive search');
    expect((await screen.findByRole('alert')).textContent).toContain('✗');
  });
});
