import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, FakeSocket, stubBrowser } from './test/fakes';
import { TitleHistory } from './TitleHistory';

const instance = (id: string, name: string, type: string, apiVersion?: string) => ({
  id,
  name,
  type,
  reachable: apiVersion !== undefined,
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

const idle = { totalCount: 0, errors: false, warnings: false };

function open(list: object[] | undefined, page: (route: string) => unknown, path = '/activity') {
  stubBrowser(path);
  const sent: Sent[] = [];
  const read: string[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (init) {
      sent.push([init.method!, route, init.body && JSON.parse(init.body as string)]);
      return answer(undefined);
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
const submit = () => fireEvent.submit(screen.getByRole('form', { name: 'Remove from the queue' }));

const episodes = {
  id: 1,
  title: 'Show.S01E01-02',
  status: 'completed',
  trackedDownloadStatus: 'warning',
  trackedDownloadState: 'importBlocked',
  statusMessages: [{ title: 'Show.mkv', messages: ['Not an upgrade'] }],
  protocol: 'torrent',
  downloadClient: 'qBittorrent',
  downloadClientHasPostImportCategory: true,
  indexer: 'Indexer',
  quality: { quality: { name: 'HDTV-720p' } },
  size: 200,
  sizeLeft: 50,
  timeLeft: '00:10:00',
  seriesId: 2,
  series: { title: 'Show' },
  episodes: [
    { seasonNumber: 1, episodeNumber: 1 },
    { seasonNumber: 1, episodeNumber: 2 },
  ],
};
const delayed = {
  id: 2,
  title: 'Film.2001',
  status: 'delay',
  protocol: 'usenet',
  size: 0,
  movieId: 4,
  movie: { title: 'Film', year: 2001 },
};
const unknown = {
  id: 3,
  title: 'Mystery',
  status: 'strange',
  trackedDownloadStatus: 'error',
  errorMessage: 'Broken',
  protocol: 'torrent',
  size: 10,
  sizeleft: 10,
  timeleft: '01:00:00',
};

const queue = (records: object[], totalRecords = records.length) => ({ totalRecords, records });

describe('queue', () => {
  it('lists, sorts, filters and pages the downloads of Sonarr v5', async () => {
    const { sent, read } = open([instance('tv', 'TV', 'sonarr', 'v5')], (route) =>
      route.includes('queue/status')
        ? { totalCount: 45, errors: false, warnings: true }
        : queue([episodes], 45),
    );
    expect(await screen.findByRole('link', { name: 'Show · 1x01, 1x02' })).toBeTruthy();
    expect(screen.getByText('⚠ Import blocked')).toBeTruthy();
    expect(screen.getByText('Show.mkv · Not an upgrade')).toBeTruthy();
    expect(screen.getByRole('cell', { name: '75%' })).toBeTruthy();
    expect(await screen.findByRole('link', { name: /Activity \(45\)/ })).toBeTruthy();
    expect(screen.getByRole('img', { name: 'The queue has warnings' })).toBeTruthy();
    const first = read.find((route) => route.includes('/queue?'))!;
    expect(first).toContain('instances/tv/api/v5/queue?page=1');
    expect(first).toContain('includeSubresources=series&includeSubresources=episodes');

    for (const column of ['Size', 'Protocol', 'Download client', 'Indexer']) {
      fireEvent.click(screen.getByRole('checkbox', { name: column }));
    }
    fireEvent.click(screen.getByRole('checkbox', { name: 'Quality' }));
    expect(screen.queryByRole('cell', { name: 'HDTV-720p' })).toBeNull();
    expect(screen.getByRole('cell', { name: 'qBittorrent' })).toBeTruthy();
    expect(window.localStorage.getItem('unifiarr.queueColumns')).toBe(
      'size,progress,timeLeft,protocol,client,indexer',
    );

    await click('Next ›');
    await screen.findByText('Page 2 of 3');
    choose('Sort by', 'series.sortTitle');
    choose('Order', 'descending');
    choose('Status', 'paused');
    choose('Protocol', 'usenet');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show unknown items' }));
    await waitFor(() =>
      expect(read.at(-1)).toContain(
        'page=1&pageSize=20&sortKey=series.sortTitle&sortDirection=descending&includeUnknownSeriesItems=false',
      ),
    );
    expect(read.at(-1)).toContain('status=paused&protocol=usenet');

    await click('Refresh');
    await screen.findByText('✓ Request sent.');
    expect(sent).toEqual([
      ['POST', 'instances/tv/api/v5/command', { name: 'RefreshMonitoredDownloads' }],
    ]);
    // A message of the instance reads the queue again.
    const count = read.length;
    act(() => FakeSocket.send('queue'));
    await waitFor(() => expect(read.length).toBeGreaterThan(count), { timeout: 2000 });
  });

  it('removes a download without deleting it unless asked, and grabs', async () => {
    const { sent } = open([instance('tv', 'TV', 'sonarr', 'v5')], (route) =>
      route.includes('queue/status') ? idle : queue([episodes, delayed]),
    );
    await click('Remove Show · 1x01, 1x02');
    const method = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Removal method' });
    expect(method.value).toBe('ignore');
    choose('Removal method', 'changeCategory');
    choose('Blocklist the release', 'blocklistAndSearch');
    submit();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await click('Download Film (2001)');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Film (2001)' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Show · 1x01, 1x02' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Show · 1x01, 1x02' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select Show · 1x01, 1x02' }));
    await click('Download selected (1)');
    await click('Remove selected (2)');
    expect(screen.getByText('⚠ Remove 2 items from the queue?')).toBeTruthy();
    // One of them cannot change category.
    expect(screen.queryByRole('option', { name: 'Change its category' })).toBeNull();
    submit();
    await waitFor(() => expect(sent).toHaveLength(4));
    expect(sent).toEqual([
      [
        'DELETE',
        'instances/tv/api/v5/queue/1?removalMethod=changeCategory&blocklistMethod=blocklistAndSearch',
        undefined,
      ],
      ['POST', 'instances/tv/api/v5/queue/grab/2', undefined],
      ['POST', 'instances/tv/api/v5/queue/grab/2', undefined],
      [
        'DELETE',
        'instances/tv/api/v5/queue/bulk?removalMethod=ignore&blocklistMethod=doNotBlocklist',
        { ids: [1, 2] },
      ],
    ]);
  });

  it('speaks to Radarr in the terms of the v3 API', async () => {
    const { sent, read } = open(
      [instance('tv', 'TV', 'sonarr'), instance('hd', 'HD', 'radarr', 'v3')],
      (route) => {
        if (route.includes('queue/status')) return { ...idle, totalCount: 2, errors: true };
        return queue([unknown, delayed, { ...delayed, id: 5 }]);
      },
    );
    expect(await screen.findByText(/cannot be reached/)).toBeTruthy();
    choose('Instance', 'hd');
    expect(await screen.findByText('✗ Unknown status')).toBeTruthy();
    expect(screen.getByText('Broken')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'The queue has errors' })).toBeTruthy();
    expect(read.find((route) => route.includes('/queue?'))).toContain('includeMovie=true');

    // Nothing is known about it: only the download client can remove it.
    await click('Remove Mystery');
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Removal method' }).value).toBe(
      'removeFromClient',
    );
    choose('Blocklist the release', 'blocklistOnly');
    submit();
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]![1]).toBe(
      'instances/hd/api/v3/queue/3?removeFromClient=true&changeCategory=false&blocklist=true&skipRedownload=true',
    );

    // Releases held back are in no download client.
    for (const box of screen.getAllByRole('checkbox', { name: 'Select Film (2001)' })) {
      fireEvent.click(box);
    }
    await click('Download selected (2)');
    for (const box of screen.getAllByRole('checkbox', { name: 'Select Film (2001)' })) {
      if (!(box as HTMLInputElement).checked) fireEvent.click(box);
    }
    await click('Remove selected (2)');
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('combobox', { name: 'Removal method' })).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    fireEvent(dialog, new Event('close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sent[1]).toEqual(['POST', 'instances/hd/api/v3/queue/grab/bulk', { ids: [2, 5] }]);
  });

  it('asks Sonarr v4 for series and episodes', async () => {
    const { read } = open([instance('tv', 'TV', 'sonarr', 'v3')], (route) =>
      route.includes('queue/status')
        ? undefined
        : queue([
            { ...episodes, episodes: undefined, episode: { seasonNumber: 2, episodeNumber: 3 } },
          ]),
    );
    expect(await screen.findByRole('link', { name: 'Show · 2x03' })).toBeTruthy();
    expect(read.find((route) => route.includes('/queue?'))).toContain(
      'includeSeries=true&includeEpisode=true',
    );
  });

  it('says when the queue is empty or cannot be read', async () => {
    open([instance('hd', 'HD', 'radarr', 'v3')], (route) =>
      route.includes('queue/status') ? idle : queue([]),
    );
    expect(await screen.findByText('The queue is empty.')).toBeTruthy();
    cleanup();
    open([instance('hd', 'HD', 'radarr', 'v3')], () => undefined);
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    cleanup();
    open([], () => undefined);
    expect(await screen.findByText(/No instance/)).toBeTruthy();
  });
});

const grabbed = {
  id: 11,
  eventType: 'grabbed',
  sourceTitle: 'Show.S01E01',
  date: '2026-01-02T03:04:00Z',
  quality: { quality: { name: 'HDTV-720p' } },
  data: { indexer: 'Indexer', releaseGroup: '' },
  seriesId: 2,
  series: { title: 'Show' },
  episode: { seasonNumber: 1, episodeNumber: 1 },
};
const odd = {
  id: 12,
  eventType: 'somethingNew',
  sourceTitle: 'Film.2001',
  date: '2026-01-02T03:04:00Z',
  movieId: 4,
  movie: { title: 'Film', year: 2001 },
};

describe('history', () => {
  it('lists, filters and pages the events, and marks a release as failed', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { sent, read } = open(
      [instance('tv', 'TV', 'sonarr', 'v5')],
      (route) => (route.includes('queue/status') ? idle : queue([grabbed, odd], 45)),
      '/activity/history',
    );
    expect(await screen.findByRole('link', { name: 'Show · 1x01' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: '↓ Grabbed' })).toBeTruthy();
    expect(screen.getByRole('cell', { name: 'somethingNew' })).toBeTruthy();
    expect(screen.getByText('indexer')).toBeTruthy();
    expect(screen.queryByText('releaseGroup')).toBeNull();
    expect(read.find((route) => route.includes('/history?'))).toContain(
      'includeSubresources=series&includeSubresources=episode',
    );

    await click('Mark Show.S01E01 as failed');
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    await click('Mark Show.S01E01 as failed');
    await screen.findByText('✓ Request sent.');
    expect(sent).toEqual([['POST', 'instances/tv/api/v5/history/failed/11', undefined]]);

    await click('Next ›');
    await screen.findByText('Page 2 of 3');
    choose('Event', '4');
    await waitFor(() => expect(read.at(-1)).toContain('page=1'));
    await waitFor(() => expect(read.at(-1)).toContain('eventType=4'));
  });

  it('asks each API in its own terms, and says when there is nothing', async () => {
    const radarr = open(
      [instance('hd', 'HD', 'radarr', 'v3')],
      (route) => (route.includes('queue/status') ? idle : queue([])),
      '/activity/history',
    );
    expect(await screen.findByText('Nothing has happened yet.')).toBeTruthy();
    expect(radarr.read.find((route) => route.includes('/history?'))).toContain('includeMovie=true');
    cleanup();
    const sonarr = open(
      [instance('tv', 'TV', 'sonarr', 'v3')],
      () => undefined,
      '/activity/history',
    );
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    expect(sonarr.read.find((route) => route.includes('/history?'))).toContain(
      'includeEpisode=true',
    );
  });
});

describe('history of a title', () => {
  const read: string[] = [];
  const sent: string[] = [];
  const show = (
    version: string,
    target: Parameters<typeof TitleHistory>[0]['target'],
    found: unknown,
  ) => {
    cleanup();
    stubBrowser('/');
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      const route = url.slice('/api/b/'.length);
      (init ? sent : read).push(route);
      if (init) return answer(undefined);
      return found ? answer(found) : answer({ error: 'upstream_failed' }, 502);
    });
    render(<TitleHistory base="b" version={version} target={target} label="Past" />);
    fireEvent.click(screen.getByRole('button', { name: 'Past' }));
  };

  it('uses the routes of each API version and marks releases as failed', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    show('v3', { movieId: 4 }, [grabbed]);
    await click('Mark Show.S01E01 as failed');
    confirm.mockReturnValue(true);
    await click('Mark Show.S01E01 as failed');
    await screen.findByText('✓ Request sent.');
    expect(sent).toEqual(['history/failed/11']);
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    expect(screen.queryByRole('dialog')).toBeNull();

    for (const [version, target, found] of [
      ['v3', { seriesId: 2 }, []],
      ['v3', { seriesId: 2, seasonNumber: 0 }, []],
      ['v5', { seriesId: 2, seasonNumber: 1 }, []],
      ['v5', { episodeId: 7 }, []],
      ['v3', { episodeId: 7 }, { records: [] }],
    ] as const) {
      show(version, target, found);
      expect(await screen.findByText('Nothing has happened yet.')).toBeTruthy();
    }
    expect(read.slice(-5)).toEqual([
      'history/series?seriesId=2',
      'history/series?seriesId=2&seasonNumber=0',
      'history/season?seriesId=2&seasonNumber=1',
      'history/episode?episodeId=7',
      'history?episodeId=7&page=1&pageSize=100&sortKey=date&sortDirection=descending',
    ]);
    show('v5', { seriesId: 2 }, undefined);
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  });
});

const blocked = {
  id: 21,
  sourceTitle: 'Show.CAM',
  date: '2026-01-02T03:04:00Z',
  protocol: 'torrent',
  message: 'Bad copy',
  seriesId: 2,
  series: { title: 'Show' },
};

describe('blocklist', () => {
  it('sorts, filters and removes releases, after a confirmation', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const { sent, read } = open(
      [instance('tv', 'TV', 'sonarr', 'v5')],
      (route) =>
        route.includes('queue/status')
          ? idle
          : queue(
              [blocked, { id: 22, sourceTitle: 'Film.CAM', movieId: 4, movie: { title: 'Film' } }],
              45,
            ),
      '/activity/blocklist',
    );
    await click('Remove Show.CAM from the blocklist');
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    await click('Remove Show.CAM from the blocklist');
    await screen.findByText('✓ Request sent.');
    const box = screen.getByRole('checkbox', { name: 'Select Film.CAM' });
    fireEvent.click(box);
    fireEvent.click(box);
    fireEvent.click(box);
    await click('Remove selected (1)');
    await click('Clear the blocklist');
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent).toEqual([
      ['DELETE', 'instances/tv/api/v5/blocklist/21', undefined],
      ['DELETE', 'instances/tv/api/v5/blocklist/bulk', { ids: [22] }],
      ['POST', 'instances/tv/api/v5/command', { name: 'ClearBlocklist' }],
    ]);
    await click('Next ›');
    await screen.findByText('Page 2 of 3');
    choose('Sort by', 'series.sortTitle');
    choose('Protocol', 'usenet');
    await waitFor(() =>
      expect(read.at(-1)).toContain(
        'blocklist?page=1&pageSize=20&sortKey=series.sortTitle&sortDirection=ascending&protocols=usenet',
      ),
    );
  });

  it('says when nothing is blocked or can be read', async () => {
    open(
      [instance('hd', 'HD', 'radarr', 'v3')],
      (route) => (route.includes('queue/status') ? idle : queue([])),
      '/activity/blocklist',
    );
    expect(await screen.findByText('The blocklist is empty.')).toBeTruthy();
    cleanup();
    open([instance('hd', 'HD', 'radarr', 'v3')], () => undefined, '/activity/blocklist');
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  });
});
