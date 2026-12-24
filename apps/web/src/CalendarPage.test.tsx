import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { days, move } from './calendar';
import { answer, serve, stubBrowser } from './test/fakes';

const instances = [
  { id: 'tv', name: 'TV', type: 'sonarr', reachable: true, issues: [] },
  { id: 'hd', name: 'HD', type: 'radarr', reachable: true, issues: [] },
  { id: 'find', name: 'Find', type: 'prowlarr', reachable: true, issues: [] },
];
const holder = (instanceId: string, values: object = {}) => ({
  instanceId,
  titleId: 3,
  hasFile: false,
  monitored: true,
  ...values,
});
const entries = [
  {
    key: 'e1',
    type: 'series',
    date: '2026-03-10T12:00:00Z',
    title: 'Show',
    release: 'air',
    seasonNumber: 1,
    episodeNumber: 2,
    episodeTitle: 'Pilot',
    holders: [holder('tv', { hasFile: true })],
  },
  {
    key: 'e2',
    type: 'series',
    date: '2026-03-12T12:00:00Z',
    title: 'Later',
    release: 'air',
    seasonNumber: 1,
    episodeNumber: 3,
    holders: [holder('tv')],
  },
  {
    key: 'm1',
    type: 'movie',
    date: '2026-03-10T00:00:00Z',
    title: 'Film',
    release: 'digital',
    holders: [holder('hd'), holder('gone', { monitored: false })],
  },
];

beforeEach(() => {
  stubBrowser('/calendar');
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 2, 11, 12) });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function open(response: () => Promise<Response>) {
  const fetch = vi.fn((path: string) => {
    if (path.includes('calendar')) return response();
    if (path.includes('health')) return answer({ instances });
    return answer({ setupRequired: false, user: { name: 'admin' } });
  });
  vi.stubGlobal('fetch', fetch);
  render(<App />);
  return fetch;
}

const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });
const day = (key: string) => within(screen.getByRole('listitem', { name: key }));
const click = (name: RegExp) =>
  act(async () => void fireEvent.click(screen.getByRole('button', { name })));

describe('calendar', () => {
  it('shows the month with what every instance has', async () => {
    open(() => answer({ entries, unavailable: [] }));
    await screen.findByRole('option', { name: 'HD' });
    await screen.findByText('Film');

    expect(day('2026-03-10').getByText('1x02 Pilot')).toBeTruthy();
    expect(day('2026-03-10').getByText('Digital release')).toBeTruthy();
    expect(day('2026-03-10').getByRole('link', { name: 'TV' }).getAttribute('href')).toBe(
      '/series/tv/3',
    );
    expect(day('2026-03-10').getByRole('link', { name: 'TV' }).parentElement!.textContent).toBe(
      'TV: ✓ Downloaded, ● Monitored',
    );
    expect(day('2026-03-12').getByRole('link').parentElement!.textContent).toContain(
      '◷ Not aired yet',
    );
    expect(
      day('2026-03-10').getByRole('link', { name: 'HD' }).parentElement!.textContent,
    ).toContain('✗ Missing');
    expect(screen.queryByRole('link', { name: 'gone' })).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Show unmonitored' }));
    expect(screen.getByRole('link', { name: 'gone' })).toBeTruthy();
    choose('Instance', 'hd');
    expect(screen.queryByText('Show')).toBeNull();
    expect(window.localStorage.getItem('unifiarr.calendar')).toContain('"instance":"hd"');
  });

  it('asks for the period of each view and moves through it', async () => {
    const fetch = open(() => answer({ entries, unavailable: [] }));
    await screen.findByText('Film');
    for (const view of ['week', 'agenda', 'forecast', 'day']) {
      await act(async () => void choose('View', view));
    }
    expect(screen.getByText('Nothing in this period.')).toBeTruthy();
    const asked = () => fetch.mock.calls.at(-1)![0];
    const today = asked();
    await click(/Previous/);
    expect(asked()).not.toBe(today);
    expect(screen.getByRole('listitem', { name: '2026-03-10' })).toBeTruthy();
    await click(/Next/);
    await click(/Next/);
    await click(/^Today/);
    expect(asked()).toBe(today);
  });

  it('computes the days of the views', () => {
    const date = new Date(2026, 2, 11);
    expect(days('month', date)).toHaveLength(42);
    expect(days('week', date)[0]!.getDate()).toBe(9);
    expect(days('forecast', date)[0]!.getDate()).toBe(10);
    expect(move('month', date, 1).getMonth()).toBe(3);
    expect(move('week', date, -1).getDate()).toBe(4);
  });

  it('names what is missing and reports failures', async () => {
    open(() => answer({ entries: [], unavailable: [{ instanceId: 'hd', error: 'x' }] }));
    expect((await screen.findByRole('alert')).textContent).toContain('Titles missing from: HD');
    cleanup();
    open(() => answer({ error: 'internal' }, 500));
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    serve({});
  });
});
