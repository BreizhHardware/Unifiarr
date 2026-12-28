import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { posterUrl } from './details';
import { answer, serve, stubBrowser, type Routes } from './test/fakes';

const instance = (id: string, name: string, type: string, apiVersion?: string) => ({
  id,
  name,
  type,
  reachable: apiVersion !== undefined,
  apiVersion,
  realtime: true,
  issues: [],
});

const base = (): Routes => ({
  'auth/session': () => answer({ setupRequired: false, user: { name: 'admin' } }),
  'unified/health': () =>
    answer({
      instances: [
        instance('tv', 'TV', 'sonarr', 'v5'),
        instance('off', 'Off', 'sonarr'),
        instance('hd', 'HD', 'radarr', 'v3'),
      ],
    }),
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(path: string, routes: Routes) {
  stubBrowser(path);
  serve({ ...base(), ...routes });
  render(<App />);
}

const images = [{ coverType: 'poster', url: '/base/MediaCover/4/poster.jpg?h=a' }];
const episode = (id: number, seasonNumber: number, values: object = {}) => ({
  id,
  seasonNumber,
  episodeNumber: id,
  title: `Episode ${id}`,
  monitored: true,
  hasFile: false,
  episodeFileId: 0,
  ...values,
});
const series = 'instances/tv/api/v5/series/4';
const episodes = 'instances/tv/api/v5/episode?seriesId=4';
const files = 'instances/tv/api/v5/episodefile?seriesId=4';

describe('series', () => {
  it('shows the seasons, latest first, and the state of every episode', async () => {
    open('/series/tv/4', {
      [series]: () =>
        answer({
          title: 'Alpha',
          year: 2000,
          network: 'ABC',
          monitored: true,
          overview: 'About it',
          images,
          seasons: [{ seasonNumber: 1, monitored: false }],
        }),
      [episodes]: () =>
        answer([
          episode(1, 1, { hasFile: true, episodeFileId: 7, airDateUtc: '2000-01-01T00:00:00Z' }),
          episode(2, 1, { airDateUtc: '2000-01-08T00:00:00Z', monitored: false }),
          episode(3, 1, { airDateUtc: '2999-01-01T00:00:00Z' }),
          episode(4, 1, { hasFile: true, episodeFileId: 8 }),
          episode(5, 0),
        ]),
      [files]: () =>
        answer([
          { id: 7, size: 2048, relativePath: 'S1/E1.mkv', quality: { quality: { name: 'HDTV' } } },
        ]),
    });

    expect(await screen.findByRole('heading', { name: 'Alpha' })).toBeTruthy();
    expect(screen.getByText('TV · 2000 · ABC · ● Monitored')).toBeTruthy();
    await screen.findByText('Season 1 · 2 of 4 episodes · ○ Not monitored');
    expect(screen.getByText('Specials · 0 of 1 episodes')).toBeTruthy();
    const row = (name: string) => within(screen.getByRole('row', { name: new RegExp(name) }));
    expect(row('Episode 1').getByText('✓ Downloaded · HDTV · 2.0 KiB')).toBeTruthy();
    expect(row('Episode 2').getByText('✗ Missing')).toBeTruthy();
    expect(row('Episode 3').getByText('◷ Not aired yet')).toBeTruthy();
    expect(row('Episode 4').getByText('✓ Downloaded')).toBeTruthy();
    expect(row('Episode 5').getByText('◷ Not aired yet')).toBeTruthy();
    expect(document.querySelector('img')!.getAttribute('src')).toBe(
      '/api/instances/tv/api/v3/mediacover/4/poster-500.jpg?h=a',
    );
  });

  it('reports a failure', async () => {
    const failure = () => answer({ error: 'upstream_failed' }, 502);
    open('/series/tv/4', { [series]: failure, [episodes]: failure, [files]: failure });
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  });

  it('cannot be shown when its instance is unreachable', async () => {
    open('/series/off/4', {});
    expect(await screen.findByText('✗ This instance cannot be reached.')).toBeTruthy();
  });

  it('has no artwork without a poster', () => {
    expect(posterUrl('tv', [{ coverType: 'banner', url: '/MediaCover/1/banner.jpg' }])).toBeFalsy();
    expect(posterUrl('tv', undefined)).toBeFalsy();
  });
});

const movie = 'instances/hd/api/v3';
const movieRoutes = (values: object, lists: Record<string, unknown[]> = {}): Routes => ({
  [`${movie}/movie/2`]: () =>
    answer({ title: 'Beta', year: 2010, runtime: 90, monitored: false, ...values }),
  ...Object.fromEntries(
    ['moviefile', 'extrafile', 'credit', 'alttitle'].map((name) => [
      `${movie}/${name}?movieId=2`,
      () => answer(lists[name] ?? []),
    ]),
  ),
});

describe('movie', () => {
  it('shows its files, people and other titles', async () => {
    open(
      '/movie/hd/2',
      movieRoutes(
        { studio: 'Studio', hasFile: true },
        {
          moviefile: [
            {
              id: 1,
              relativePath: 'Beta.mkv',
              size: 1024,
              quality: { quality: { name: 'Bluray' } },
              languages: [{ name: 'English' }, { name: 'French' }],
              releaseGroup: 'GRP',
              edition: 'Cut',
            },
          ],
          extrafile: [{ id: 1, relativePath: 'Beta.srt', type: 'subtitle' }],
          credit: [
            { id: 1, personName: 'Actor', type: 'cast', character: 'Hero' },
            { id: 2, personName: 'Maker', type: 'crew', job: 'Director' },
          ],
          alttitle: [{ id: 1, title: 'Gamma' }],
        },
      ),
    );

    expect(
      await screen.findByText('HD · 2010 · Studio · 90 min · ○ Not monitored · ✓ Downloaded'),
    ).toBeTruthy();
    const rows = await screen.findAllByRole('row');
    expect(rows.map((row) => row.textContent)).toContain(
      'Beta.mkvBluray1.0 KiBEnglish, FrenchGRPCutDelete file',
    );
    expect(screen.getByRole('row', { name: 'Actor Hero' })).toBeTruthy();
    expect(screen.getByRole('row', { name: 'Maker Director' })).toBeTruthy();
    expect(screen.getByRole('row', { name: 'Beta.srt subtitle' })).toBeTruthy();
    expect(screen.getByRole('row', { name: 'Gamma' })).toBeTruthy();
  });

  it('leaves out what it does not have', async () => {
    open('/movie/hd/2', movieRoutes({ hasFile: false }));
    expect(
      await screen.findByText('HD · 2010 · 90 min · ○ Not monitored · ✗ Missing files'),
    ).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});
