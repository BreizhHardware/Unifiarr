import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { CleanupPage } from './CleanupPage';
import { Favourite } from './Favourite';
import { answer, stubBrowser } from './test/fakes';
import type { Health } from './useHealth';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const instance = (id: string, type: Health['type']): Health => ({
  id,
  name: id.toUpperCase(),
  type,
  reachable: true,
  realtime: true,
  issues: [],
});
const instances = [instance('r', 'radarr'), instance('s', 'sonarr'), instance('p', 'prowlarr')];

const rules = {
  enabled: true,
  instances: ['r'],
  watchedDays: 90,
  unwatchedDays: 0,
  seriesScope: 'season',
  protectFavourites: true,
  excludedTags: [],
  excludedCollections: [],
  after: 'unmonitor',
  maxPerRun: 2,
  automatic: false,
  graceDays: 7,
};

function serve(routes: Record<string, unknown>) {
  const sent: [string, unknown][] = [];
  stubBrowser('/');
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (init) {
      sent.push([`${init.method} ${url}`, init.body && JSON.parse(init.body as string)]);
      return Promise.resolve(new Response(null, { status: 204 }));
    }
    const reply = routes[url.replace('/api/', '')];
    if (typeof reply === 'string') return answer({ error: reply }, 409);
    return reply === undefined ? answer({}, 500) : answer(reply);
  });
  return sent;
}

const page = (list: Health[] | undefined = instances) =>
  render(
    <MemoryRouter>
      <CleanupPage instances={list} />
    </MemoryRouter>,
  );

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));

describe('cleanup', () => {
  it('saves the rules and lists what a dry run finds', async () => {
    const sent = serve({
      'cleanup/rules': { rules, mediaServers: 1 },
      'cleanup/preview': {
        size: 3072,
        unmatched: 2,
        candidates: [
          {
            instanceId: 'r',
            id: 1,
            title: 'Film',
            year: 2020,
            size: 1024,
            watched: true,
            since: '2026-01-01T00:00:00Z',
          },
          {
            instanceId: 's',
            id: 2,
            title: 'Show',
            season: 1,
            size: 2048,
            watched: false,
            since: '2026-01-01T00:00:00Z',
          },
          {
            instanceId: 'gone',
            id: 3,
            title: 'Other',
            size: 0,
            watched: false,
            since: '2026-01-01T00:00:00Z',
          },
        ],
      },
    });
    page();
    fireEvent.change(await screen.findByLabelText('Excluded tags'), {
      target: { value: 'keep, ,kids' },
    });
    fireEvent.click(screen.getByLabelText('S'));
    expect(screen.queryByLabelText('P')).toBeNull();
    click('Save');
    await waitFor(() =>
      expect(sent).toEqual([
        [
          'PUT /api/cleanup/rules',
          { ...rules, instances: ['r', 's'], excludedTags: ['keep', 'kids'] },
        ],
      ]),
    );
    click('Run the dry run');
    await screen.findByText('3 to delete, 3.0 KiB');
    screen.getByText(/2 kept because/);
    expect(screen.getByRole('link', { name: 'Film (2020)' }).getAttribute('href')).toBe(
      '/movie/r/1',
    );
    expect(screen.getByRole('link', { name: 'Show · Season 1' }).getAttribute('href')).toBe(
      '/series/s/2',
    );
  });

  it('deletes what is chosen once confirmed, and shows the log', async () => {
    const candidate = (id: number, season?: number) => ({
      instanceId: 'r',
      id,
      title: `T${id}`,
      season,
      size: 1024,
      watched: true,
      since: '2026-01-01T00:00:00Z',
    });
    const entry = (id: number, outcome: string) => ({
      ...candidate(id, id),
      id,
      at: '2026-02-01T00:00:00Z',
      outcome,
    });
    serve({
      'cleanup/rules': { rules, mediaServers: 1 },
      'cleanup/preview': {
        size: 3072,
        unmatched: 0,
        candidates: [candidate(1), candidate(2, 1), candidate(3)],
      },
      'cleanup/log': [entry(5, 'deleted'), entry(6, 'failed')],
    });
    const sent: unknown[] = [];
    let refuse = false;
    const get = globalThis.fetch;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (url !== '/api/cleanup/delete') return get(url, init);
      sent.push(JSON.parse(init!.body as string));
      if (refuse) return answer({ error: 'too_many' }, 400);
      return answer({ items: [{ outcome: 'deleted' }, { outcome: 'kept' }] });
    });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    page();
    await screen.findByText('Failed', { exact: false });
    click('Run the dry run');
    const box = (title: string) => screen.findByRole('checkbox', { name: new RegExp(title) });
    fireEvent.click(await box('T1'));
    fireEvent.click(await box('T2'));
    fireEvent.click(await box('T3'));
    // Over the limit.
    const button = () => screen.getByRole('button', { name: /Delete selected/ });
    expect(button()).toHaveProperty('disabled', true);
    fireEvent.click(await box('T3'));
    fireEvent.click(button());
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('2 titles (2.0 KiB)'));
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    refuse = true;
    fireEvent.click(button());
    await screen.findByText(/Too many titles/);
    refuse = false;
    fireEvent.click(button());
    await screen.findByText('1 of 2 deleted.');
    expect(sent[1]).toEqual({
      items: [
        { instanceId: 'r', id: 1 },
        { instanceId: 'r', id: 2, season: 1 },
      ],
    });
  });

  it('says why nothing is judged', async () => {
    serve({ 'cleanup/rules': { rules, mediaServers: 0 }, 'cleanup/preview': 'history_empty' });
    page();
    await screen.findByText(/No media server is declared/);
    click('Run the dry run');
    await screen.findByText(/Nothing was ever played/);
    cleanup();
    serve({ 'cleanup/rules': { rules, mediaServers: 1 } });
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'Run the dry run' }));
    await screen.findByText(/An unexpected error|Something went wrong|✗/);
  });

  it('waits for the rules and the instances', async () => {
    serve({});
    page(undefined);
    await screen.findByRole('alert');
    cleanup();
    serve({ 'cleanup/rules': { rules, mediaServers: 1 } });
    page(undefined);
    screen.getByText('Loading…');
  });

  it('hearts and unhearts a title', async () => {
    const sent = serve({ favourites: [{ type: 'movie', externalId: 7 }] });
    render(<Favourite type="movie" externalId={7} />);
    const on = await screen.findByRole('button', { name: /Favourite/ });
    expect(on.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(on);
    await waitFor(() => expect(sent[0]?.[0]).toBe('DELETE /api/favourites/movie/7'));
    cleanup();
    const added = serve({ favourites: [] });
    render(<Favourite type="series" externalId={8} />);
    fireEvent.click(await screen.findByRole('button', { name: /Add to favourites/ }));
    await waitFor(() => expect(added[0]?.[0]).toBe('PUT /api/favourites/series/8'));
  });
});

describe('automatic cleanup', () => {
  const automatic = { ...rules, automatic: true, graceDays: 7 };
  const waiting = [
    { instanceId: 'r', id: 1, title: 'Old', size: 1, due: '2027-01-01T00:00:00Z', kept: false },
    {
      instanceId: 'x',
      id: 2,
      season: 1,
      title: 'Mine',
      size: 1,
      due: '2027-01-01T00:00:00Z',
      kept: true,
    },
  ];

  it('asks before it is turned on', async () => {
    const sent = serve({ 'cleanup/rules': { rules: { ...rules, graceDays: 7 }, mediaServers: 1 } });
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    vi.stubGlobal('confirm', confirm);
    page();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Delete without asking' }));
    click('Save');
    expect(sent).toEqual([]);
    click('Save');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(confirm.mock.calls[0]![0]).toContain('7 days');
  });

  it('lists what waits, to keep it or check again', async () => {
    const sent = serve({
      'cleanup/rules': { rules: automatic, mediaServers: 1 },
      'cleanup/pending': waiting,
    });
    page();
    fireEvent.click(await screen.findByRole('button', { name: 'Keep · Old' }));
    click('Allow again · Mine · Season 1');
    click('Check now');
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[0]).toEqual(['PUT /api/cleanup/pending', { instanceId: 'r', id: 1, kept: true }]);
    expect(sent[2]![0]).toBe('POST /api/cleanup/run');
  });

  it('says when nothing waits', async () => {
    serve({ 'cleanup/rules': { rules: automatic, mediaServers: 1 }, 'cleanup/pending': [] });
    page();
    await screen.findByText('Nothing is waiting.');
  });
});

describe('cleanup notifications', () => {
  const automatic = { ...rules, automatic: true };
  const open = async (configured: boolean) => {
    const sent = serve({
      'cleanup/rules': { rules: automatic, mediaServers: 1 },
      'cleanup/pending': [],
      'cleanup/notification': { configured },
    });
    page();
    await screen.findByRole('form', { name: 'Notifications' });
    return sent;
  };

  it('saves a webhook', async () => {
    const sent = await open(false);
    expect(screen.queryByRole('button', { name: 'Send a test' })).toBeNull();
    const input = screen.getByLabelText('Discord webhook') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'https://discord.com/api/webhooks/1/a' } });
    fireEvent.submit(screen.getByRole('form', { name: 'Notifications' }));
    await screen.findByText('Webhook saved.');
    expect(input.value).toBe('');
    expect(sent).toEqual([
      ['PUT /api/cleanup/notification', { url: 'https://discord.com/api/webhooks/1/a' }],
    ]);
  });

  it('tests and removes the one that is set', async () => {
    const sent = await open(true);
    await screen.findByText(/A webhook is set/);
    click('Send a test');
    await screen.findByText('Test sent.');
    click('Remove the webhook');
    await screen.findByText('Webhook removed.');
    expect(sent.map(([request]) => request)).toEqual([
      'POST /api/cleanup/notification/test',
      'PUT /api/cleanup/notification',
    ]);
  });
});
