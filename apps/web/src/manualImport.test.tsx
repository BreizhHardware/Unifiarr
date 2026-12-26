import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { problem, split, type Candidate } from './manualImport';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const instance = (id: string, type: string, apiVersion: string) => ({
  id,
  name: id,
  type,
  reachable: true,
  apiVersion,
  realtime: true,
  issues: [],
});

type Sent = [method: string, path: string, body: unknown];

function open(list: object[], path: string, page: (route: string, body?: unknown) => unknown) {
  stubBrowser(path);
  const sent: Sent[] = [];
  const read: string[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    const body = init?.body ? JSON.parse(init.body as string) : undefined;
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances: list });
    if (route.includes('queue/status')) {
      return answer({ totalCount: 0, errors: false, warnings: false });
    }
    if (init) sent.push([init.method!, route, body]);
    else read.push(route);
    const found = page(route.replace(/^instances\/\w+\/api\/v\d\//, ''), body);
    return found ? answer(found) : answer({ error: 'upstream_failed' }, 502);
  });
  render(<App />);
  return { sent, read };
}

const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const choose = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
const type = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name }), { target: { value } });
const pick = (name: string, values: string[]) => {
  const list = screen.getByRole<HTMLSelectElement>('listbox', { name });
  for (const option of list.options) option.selected = values.includes(option.value);
};
const list = async (folder: string) => {
  await screen.findByRole('form', { name: 'Manual import' });
  type('Folder path', folder);
  await click('List files');
};

const episode = { id: 7, seasonNumber: 1, episodeNumber: 3, title: 'Pilot' };
const show = { id: 2, title: 'Show', year: 2000, seasons: [{ seasonNumber: 1 }] };
const quality = { quality: { id: 3, name: 'WEBDL-1080p' } };
const english = [{ id: 1, name: 'English' }];
const known: Candidate = {
  id: 1,
  path: '/dl/known.mkv',
  relativePath: 'known.mkv',
  size: 100,
  series: show,
  seasonNumber: 1,
  episodes: [episode],
  quality,
  languages: english,
  releaseGroup: 'GRP',
  indexerFlags: 1,
  releaseType: 'singleEpisode',
  rejections: [],
};
const unknown: Candidate = {
  id: 2,
  path: '/dl/unknown.mkv',
  size: 5,
  rejections: [{ reason: 'unknownSeries', message: 'Unknown series' }, { reason: 'Sample' }],
};

const references: Record<string, unknown> = {
  series: [show],
  movie: [{ id: 4, title: 'Film', year: 2001 }],
  'qualityprofile/schema': {
    items: [{ items: [{ quality: { id: 3, name: 'WEBDL-1080p' }, items: [] }] }],
  },
  language: [{ id: -2, name: 'Original' }, ...english, { id: 2, name: 'French' }],
  indexerflag: [
    { id: 1, name: 'Freeleech' },
    { id: 2, name: 'Halfleech' },
  ],
  'episode?seriesId=2': [
    { id: 8, seasonNumber: 1, episodeNumber: 4, title: 'Second' },
    episode,
    { id: 9, seasonNumber: 2, episodeNumber: 1 },
  ],
};

describe('manual import', () => {
  it('corrects files and imports them into Sonarr', async () => {
    const { sent, read } = open(
      [instance('tv', 'sonarr', 'v5')],
      '/activity/import',
      (route, body) => {
        if (route.startsWith('manualimport?')) return [known, unknown];
        if (route === 'manualimport') {
          const [file] = body as { id: number }[];
          return [{ rejections: [], ...(file!.id === 1 && { episodes: [episode] }) }];
        }
        if (route === 'command') return { id: 1 };
        return references[route];
      },
    );
    await list('/dl');
    expect(await screen.findByText('⚠ Unknown series')).toBeTruthy();
    expect(screen.getByText('⚠ Sample')).toBeTruthy();
    expect(read).toContain(
      'instances/tv/api/v5/manualimport?filterExistingFiles=true&folder=%2Fdl',
    );

    // Nothing is imported while something is missing.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
    await click('Import selected');
    expect(screen.getByText('✗ Choose whether to move or copy the files.')).toBeTruthy();
    choose('Import mode', 'move');
    await click('Import selected');
    expect(screen.getByText('✗ Choose the series of /dl/unknown.mkv.')).toBeTruthy();

    await click('Edit /dl/unknown.mkv');
    await screen.findByRole('form', { name: 'Edit the file' });
    await click('Cancel');
    await click('Edit /dl/unknown.mkv');
    await screen.findByRole('form', { name: 'Edit the file' });
    choose('Series', '2');
    choose('Season', '1');
    fireEvent.click(await screen.findByRole('checkbox', { name: '1x04 · Second' }));
    choose('Quality', '3');
    pick('Languages', ['2']);
    pick('Indexer flags', ['1', '2']);
    type('Release group', 'NEW');
    choose('Release type', 'multiEpisode');
    await click('Apply');
    await waitFor(() => expect(screen.queryByText('⚠ Unknown series')).toBeNull());
    expect(sent[0]).toEqual([
      'POST',
      'instances/tv/api/v5/manualimport',
      [
        expect.objectContaining({
          id: 2,
          seriesId: 2,
          seasonNumber: 1,
          episodeIds: [8],
          indexerFlags: 3,
          releaseGroup: 'NEW',
          releaseType: 'multiEpisode',
          languages: [{ id: 2, name: 'French' }],
          quality: { quality: { id: 3, name: 'WEBDL-1080p' } },
        }),
      ],
    ]);

    await click('Import selected');
    await screen.findByText('✓ Request sent.');
    expect(sent[1]![2]).toEqual({
      name: 'ManualImport',
      importMode: 'move',
      files: [
        expect.objectContaining({ path: '/dl/known.mkv', seriesId: 2, episodeIds: [7] }),
        expect.objectContaining({ path: '/dl/unknown.mkv', seriesId: 2, episodeIds: [8] }),
      ],
    });

    const box = screen.getByRole('checkbox', { name: 'Select known.mkv' });
    fireEvent.click(box);
    fireEvent.click(box);
    fireEvent.click(box);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select all' }));
  });

  it('scans folders, keeps favourites and tests the parsing', async () => {
    const { sent } = open([instance('hd', 'radarr', 'v3')], '/activity/import', (route) => {
      if (route === 'command') return { id: 1 };
      if (route.startsWith('filesystem')) {
        return { directories: [{ name: 'dl', path: '/dl/' }] };
      }
      if (route.startsWith('manualimport')) return [];
      if (route === 'parse?title=Film') {
        return {
          parsedMovieInfo: { quality: { quality: { name: 'Bluray' } }, releaseGroup: 'GRP' },
          movie: { title: 'Film', year: 2001 },
          languages: english,
          customFormats: [{ name: 'HDR' }],
          customFormatScore: 10,
        };
      }
      if (route === 'parse?title=junk') return {};
      return undefined;
    });
    await click('Browse');
    await click('dl');
    await click('Add to favourites');
    expect(window.localStorage.getItem('unifiarr.folders.hd')).toBe('["/dl/"]');
    type('Folder path', '');
    await click('★ /dl/');
    await click('Scan and import');
    await screen.findByText('✓ Request sent.');
    expect(sent[0]![2]).toEqual({ name: 'DownloadedMoviesScan', path: '/dl/' });
    await click('Remove from favourites');
    expect(screen.queryByRole('list', { name: 'Favourite folders' })).toBeNull();
    await click('List files');
    expect(await screen.findByText('No video file was found.')).toBeTruthy();

    type('Release', 'Film');
    await click('Parse');
    expect(await screen.findByText('Bluray')).toBeTruthy();
    expect(screen.getByText('HDR')).toBeTruthy();
    type('Release', 'junk');
    await click('Parse');
    expect(await screen.findByText('Nothing was recognised in this title.')).toBeTruthy();
    type('Release', 'broken');
    await click('Parse');
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  });

  it('imports a finished download from the queue, and reports failures', async () => {
    const movie = { id: 4, title: 'Film', year: 2001 };
    const file = {
      id: 1,
      path: '/dl/film.mkv',
      size: 100,
      movie,
      quality,
      languages: english,
    };
    let broken = false;
    const { sent, read } = open([instance('hd', 'radarr', 'v3')], '/activity', (route) => {
      if (route.startsWith('queue?')) {
        return {
          totalRecords: 1,
          records: [
            {
              id: 1,
              title: 'Film.2001',
              status: 'completed',
              trackedDownloadStatus: 'warning',
              downloadId: 'abc',
              protocol: 'torrent',
              size: 1,
              movieId: 4,
              movie,
            },
          ],
        };
      }
      if (broken) return undefined;
      if (route.startsWith('manualimport?')) return [file];
      if (route === 'manualimport') return [{}];
      if (route === 'command') return { id: 1 };
      return references[route];
    });
    await click('Import Film (2001) by hand');
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(await dialog.findByRole('checkbox', { name: 'Select /dl/film.mkv' }));
    expect(read).toContain(
      'instances/hd/api/v3/manualimport?filterExistingFiles=true&downloadId=abc',
    );
    await click('Import selected');
    await screen.findByText('✓ Request sent.');
    expect(sent[0]![2]).toEqual({
      name: 'ManualImport',
      importMode: 'auto',
      files: [expect.objectContaining({ movieId: 4, path: '/dl/film.mkv' })],
    });

    await click('Edit /dl/film.mkv');
    await screen.findByRole('form', { name: 'Edit the file' });
    choose('Movie', '4');
    await click('Apply');
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]![2]).toEqual([expect.objectContaining({ movieId: 4 })]);

    await click('Edit /dl/film.mkv');
    await screen.findByRole('form', { name: 'Edit the file' });
    broken = true;
    await click('Apply');
    await screen.findByText('✗ The request failed. Check the server logs.');
    // The selection is cleared once the files are sent.
    fireEvent.click(dialog.getByRole('checkbox', { name: 'Select /dl/film.mkv' }));
    await click('Import selected');
    await waitFor(() => expect(sent).toHaveLength(4));
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says when the files or the choices cannot be read', async () => {
    open([instance('tv', 'sonarr', 'v3')], '/activity/import', (route) => {
      if (route.startsWith('manualimport?')) return route.includes('bad') ? undefined : [known];
      if (route === 'episode?seriesId=2') return undefined;
      return references[route];
    });
    await list('/dl');
    await click('Edit known.mkv');
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    await list('/bad');
    await waitFor(() => expect(screen.queryByRole('table')).toBeNull());
    cleanup();
    open([instance('tv', 'sonarr', 'v3')], '/activity/import', (route) =>
      route.startsWith('manualimport?') ? [known] : undefined,
    );
    await list('/dl');
    await click('Edit known.mkv');
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  });

  it('only corrects the files that are already in the library', async () => {
    const { sent } = open([instance('tv', 'sonarr', 'v3')], '/activity/import', (route) =>
      route.startsWith('manualimport?') ? [{ ...known, episodeFileId: 30 }] : { id: 1 },
    );
    await list('/dl');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Select known.mkv' }));
    choose('Import mode', 'copy');
    await click('Import selected');
    await screen.findByText('✓ Request sent.');
    expect(sent).toEqual([
      ['PUT', 'instances/tv/api/v3/episodefile/bulk', [expect.objectContaining({ id: 30 })]],
    ]);
  });

  it('knows what is missing and which files only need corrections', () => {
    expect(problem([{ ...known, series: undefined }], false)).toContain('movie');
    expect(problem([{ ...known, seasonNumber: undefined }], true)).toContain('season');
    expect(problem([{ ...known, episodes: [] }], true)).toContain('episodes');
    expect(problem([{ ...known, quality: undefined }], true)).toContain('quality');
    expect(problem([{ ...known, languages: [] }], true)).toContain('languages');
    expect(problem([known, { ...known, id: 3 }], true)).toContain('same episode');
    const library = { ...known, episodeFileId: 30 };
    expect(split([library], [library], true)).toEqual({
      imports: [],
      changes: [expect.objectContaining({ id: 30 })],
    });
    const moved = { ...library, episodes: [{ ...episode, id: 8 }] };
    expect(split([moved], [library], true).imports).toHaveLength(1);
  });
});
