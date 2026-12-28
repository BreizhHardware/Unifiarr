import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, serve, stubBrowser, type Routes } from './test/fakes';

const instance = (id: string, name: string, type: string) => ({
  id,
  name,
  type,
  reachable: true,
  realtime: true,
  issues: [],
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function open(instances: unknown[], routes: Routes = {}) {
  stubBrowser('/collections');
  serve({
    'auth/session': () => answer({ setupRequired: false, user: { name: 'admin' } }),
    'unified/health': () => answer({ instances }),
    ...routes,
  });
  render(<App />);
}

const movie = (tmdbId: number, year: number, isExisting: boolean) => ({
  tmdbId,
  year,
  title: `Film ${tmdbId}`,
  isExisting,
});

describe('collections', () => {
  it('lists those of every Radarr with their movies', async () => {
    open(
      [
        instance('hd', 'HD', 'radarr'),
        instance('uhd', 'UHD', 'radarr'),
        instance('down', 'Down', 'radarr'),
      ],
      {
        'instances/hd/api/v3/collection': () =>
          answer([
            { id: 2, title: 'Zeta', monitored: false, movies: [] },
            {
              id: 1,
              title: 'Alpha',
              monitored: true,
              movies: [movie(2, 2002, false), movie(1, 2001, true)],
            },
          ]),
        'instances/uhd/api/v3/collection': () => answer([]),
        'instances/down/api/v3/collection': () => answer({ error: 'upstream_failed' }, 502),
      },
    );

    const hd = within(await screen.findByRole('region', { name: 'HD' }));
    await hd.findByText('Alpha · 1 of 2 in the library · ● Monitored');
    expect(
      hd.getAllByRole('group').map((group) => group.querySelector('summary')!.textContent),
    ).toEqual([
      'Alpha · 1 of 2 in the library · ● Monitored',
      'Zeta · 0 of 0 in the library · ○ Not monitored',
    ]);
    const films = hd.getAllByRole('listitem', { hidden: true });
    expect(films.map((item) => item.textContent)).toEqual([
      'Film 1 (2001) · ✓ In the library',
      'Film 2 (2002) · ✗ Not in the library · Add',
    ]);
    expect(await screen.findByText('No collection.')).toBeTruthy();
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  });

  it('needs a Radarr', async () => {
    open([instance('tv', 'TV', 'sonarr')]);
    expect(await screen.findByText('No instance is configured.')).toBeTruthy();
  });
});
