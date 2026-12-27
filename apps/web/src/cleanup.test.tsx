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
    expect(screen.getByRole('link', { name: 'Film' }).getAttribute('href')).toBe('/movie/r/1');
    expect(screen.getByRole('link', { name: 'Show' }).getAttribute('href')).toBe('/series/s/2');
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
