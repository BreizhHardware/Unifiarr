import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { MovieSubtitles, SeriesSubtitles, WantedSubtitles } from './Subtitles';
import { answer, stubBrowser } from './test/fakes';
import type { Health } from './useHealth';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const bazarr: Health = {
  id: 'b',
  name: 'Bazarr',
  type: 'bazarr',
  sonarr: 's',
  radarr: 'r',
  reachable: true,
  realtime: false,
  version: '1.6',
  issues: [],
};

const french = { name: 'French', code2: 'fr', forced: true, hi: true };
const english = { name: 'English', code2: 'en', forced: false, hi: false, path: '/a.srt' };
const movie = { radarrId: 1, title: 'Film', subtitles: [english], missing_subtitles: [french] };

function serve(routes: Record<string, unknown>) {
  const sent: string[] = [];
  stubBrowser('/');
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (url === '/api/unified/health') return answer({ instances: [bazarr] });
    const route = url.replace('/api/instances/b/api/', '');
    if (init) {
      sent.push(`${init.method} ${route}`);
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    const reply = routes[route];
    return reply === undefined ? answer({}, 502) : answer(reply);
  });
  return sent;
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('subtitles', () => {
  it('searches, deletes and picks by hand for a movie', async () => {
    const sent = serve({
      'movies?radarrid%5B%5D=1': { data: [movie] },
      'providers/movies?radarrid=1': {
        data: [
          {
            provider: 'p',
            subtitle: 'x',
            language: 'fr',
            score: 90,
            release_info: ['A'],
            forced: 'False',
            hearing_impaired: 'True',
            original_format: 'False',
          },
        ],
      },
    });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    render(<MovieSubtitles bazarr="b" id="1" />);
    const missing = 'Film French · Forced · Hearing impaired';
    await screen.findByText(/Missing: French/);
    click(`Search ${missing}`);
    await waitFor(() =>
      expect(sent).toEqual(['PATCH movies/subtitles?radarrid=1&language=fr&forced=True&hi=True']),
    );
    click('Delete Film English');
    expect(sent).toHaveLength(1);
    confirm.mockReturnValue(true);
    click('Delete Film English');
    await waitFor(() =>
      expect(sent[1]).toBe(
        'DELETE movies/subtitles?radarrid=1&language=en&forced=False&hi=False&path=%2Fa.srt',
      ),
    );
    click('Interactive search for Film');
    fireEvent.click(await screen.findByRole('button', { name: 'Download fr p' }));
    await waitFor(() => expect(sent[2]).toMatch(/^POST providers\/movies\?radarrid=1&hi=True/));
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('lists the episodes that have something to tell, the latest first', async () => {
    const episode = (number: number, subtitles: unknown[]) => ({
      sonarrEpisodeId: number,
      season: 1,
      episode: number,
      title: 'E',
      subtitles,
      missing_subtitles: [],
    });
    const sent = serve({
      'episodes?seriesid%5B%5D=2': {
        data: [episode(1, [english]), episode(2, [{ ...english, path: null }]), episode(3, [])],
      },
      'providers/episodes?episodeid=2': { data: [] },
    });
    render(<SeriesSubtitles bazarr="b" id="2" />);
    await screen.findByText('1x02 E');
    expect(screen.queryByText('1x03 E')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete 1x02 E English' })).toBeNull();
    click('Search all missing subtitles');
    await waitFor(() => expect(sent).toEqual(['PATCH series?seriesid=2&action=search-missing']));
    click('Interactive search for 1x02 E');
    await within(screen.getByRole('dialog')).findByText('Nothing found.');
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    click('Interactive search for 1x01 E');
    await within(screen.getByRole('dialog')).findByRole('alert');
  });

  it('says when a series has nothing to tell', async () => {
    serve({ 'episodes?seriesid%5B%5D=2': { data: [] } });
    render(<SeriesSubtitles bazarr="b" id="2" />);
    await screen.findByText('Nothing found.');
  });

  it('says when Bazarr cannot be read', async () => {
    serve({});
    render(<SeriesSubtitles bazarr="b" id="2" />);
    await screen.findByText('✗ Bazarr cannot be read.');
  });

  it('lists what is still wanted', async () => {
    serve({
      'movies/wanted?start=0&length=100': {
        total: 1,
        data: [{ radarrId: 1, title: 'Film', missing_subtitles: [french] }],
      },
      'episodes/wanted?start=0&length=100': {
        total: 3,
        data: [
          {
            sonarrSeriesId: 2,
            seriesTitle: 'Show',
            episode_number: '1x01',
            episodeTitle: 'Pilot',
            missing_subtitles: [french],
          },
        ],
      },
    });
    window.history.pushState({}, '', '/wanted');
    render(<App />);
    const film = await screen.findByRole('link', { name: 'Film' });
    expect(film.getAttribute('href')).toBe('/movie/r/1');
    await screen.findByRole('link', { name: 'Show 1x01' });
    screen.getByText('And 2 more.');
    cleanup();
    serve({});
    render(<WantedSubtitles instances={[{ ...bazarr, sonarr: undefined }]} />);
    await screen.findByText('✗ Bazarr cannot be read.');
  });

  it('shows Bazarr in the status without what it lacks', async () => {
    serve({});
    window.history.pushState({}, '', '/system/status');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Details' }));
    await screen.findByRole('dialog');
    expect(screen.queryByText(/API/)).toBeNull();
  });
});
