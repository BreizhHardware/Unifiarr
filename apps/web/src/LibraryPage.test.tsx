import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { formatSize } from './library';
import { answer, FakeSocket, serve, stubBrowser, type Routes } from './test/fakes';

const instance = (id: string, name: string, type: string) => ({
  id,
  name,
  type,
  reachable: true,
  realtime: true,
  issues: [],
});
const instances = [
  instance('tv', 'TV', 'sonarr'),
  instance('hd', 'HD', 'radarr'),
  instance('uhd', 'UHD', 'radarr'),
  instance('find', 'Find', 'prowlarr'),
];

const copy = (instanceId: string, values: object = {}) => ({
  instanceId,
  id: 1,
  apiVersion: 'v3',
  monitored: true,
  added: '2026-01-01T00:00:00Z',
  sizeOnDisk: 0,
  fileCount: 0,
  expectedCount: 1,
  ...values,
});
const title = (name: string, type: string, year: number, copies: object[]) => ({
  key: name,
  type,
  title: name,
  sortTitle: name.toLowerCase(),
  year,
  overview: `About ${name}`,
  poster: type === 'series' ? '/poster.jpg' : undefined,
  copies,
});
const titles = [
  title('9 Lives', 'movie', 1990, [copy('hd', { monitored: false })]),
  title('Alpha', 'series', 2000, [
    copy('tv', { fileCount: 3, expectedCount: 8, sizeOnDisk: 5, added: '2026-03-01T00:00:00Z' }),
  ]),
  title('Beta', 'movie', 2010, [
    copy('hd', { fileCount: 1, sizeOnDisk: 2 * 1024 ** 3 }),
    copy('uhd', { monitored: false }),
  ]),
  title('Bravo', 'movie', 1980, [copy('gone')]),
];

const routes = (library: object = { titles, unavailable: [] }): Routes => ({
  'auth/session': () => answer({ setupRequired: false, user: { name: 'admin' } }),
  'unified/health': () => answer({ instances }),
  'unified/library': () => answer(library),
});

beforeEach(() => stubBrowser('/'));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const shown = () =>
  screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
const choose = (label: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name: label }), { target: { value } });
const item = (name: string) => within(screen.getByRole('listitem', { name }));

async function open(library?: object) {
  const fetch = serve(routes(library));
  render(<App />);
  await screen.findByRole('searchbox', { name: 'Search' });
  await screen.findByRole('option', { name: 'UHD' });
  return fetch;
}

describe('library', () => {
  it('is the home page and shows every title with its copies', async () => {
    await open();
    await screen.findByRole('listitem', { name: 'Alpha' });
    expect(window.location.pathname).toBe('/library');
    expect(shown()).toEqual(['9 Lives', 'Alpha', 'Beta', 'Bravo']);
    expect(item('Alpha').getByRole('listitem').textContent).toBe(
      'TV: ● Monitored, 3 of 8 episodes',
    );
    expect(
      item('Beta')
        .getAllByRole('listitem')
        .map((copies) => copies.textContent),
    ).toEqual(['HD: ● Monitored, ✓ Downloaded', 'UHD: ○ Not monitored, ✗ Missing files']);
    // An instance that left the configuration keeps its identifier.
    expect(item('Bravo').getByRole('listitem').textContent).toContain('gone: ');
    expect(screen.queryByRole('option', { name: 'Find' })).toBeNull();
  });

  it('searches from the header, and offers to add what is missing', async () => {
    await open();
    const header = within(screen.getByRole('search', { name: 'Find a title' }));
    const box = header.getByRole('searchbox');
    const type = (value: string) => fireEvent.change(box, { target: { value } });

    fireEvent.submit(screen.getByRole('search', { name: 'Find a title' }));
    expect(window.location.pathname).toBe('/library');
    type('a');
    fireEvent.keyDown(box, { key: 'a' });
    expect(await header.findByRole('link', { name: 'Alpha (2000)' })).toBeTruthy();
    fireEvent.keyDown(box, { key: 'Escape' });
    expect(header.queryByRole('link')).toBeNull();

    fireEvent.change(screen.getByRole('searchbox', { name: 'Search' }), {
      target: { value: 'Captain' },
    });
    const offer = screen.getByRole('link', { name: 'Search for “Captain” to add it' });
    expect(offer.getAttribute('href')).toBe('/add?term=Captain');

    type('Captain');
    fireEvent.click(header.getByRole('link', { name: 'Search for “Captain”' }));
    expect(window.location.search).toBe('?term=Captain');
    type('Kirk & co');
    fireEvent.submit(screen.getByRole('search', { name: 'Find a title' }));
    expect(window.location.search).toBe('?term=Kirk%20%26%20co');
  });

  it('searches, filters and sorts', async () => {
    await open();
    await screen.findByRole('listitem', { name: 'Alpha' });
    const search = screen.getByRole('searchbox', { name: 'Search' });
    fireEvent.change(search, { target: { value: ' br ' } });
    expect(shown()).toEqual(['Bravo']);
    fireEvent.change(search, { target: { value: 'nothing' } });
    expect(screen.getByText('No title matches.')).toBeTruthy();
    fireEvent.change(search, { target: { value: '' } });

    choose('Type', 'series');
    expect(shown()).toEqual(['Alpha']);
    choose('Type', 'all');
    choose('Instance', 'uhd');
    expect(shown()).toEqual(['Beta']);
    choose('Instance', 'all');
    choose('State', 'unmonitored');
    expect(shown()).toEqual(['9 Lives', 'Beta']);
    choose('State', 'monitored');
    expect(shown()).toEqual(['Alpha', 'Beta', 'Bravo']);
    choose('State', 'missing');
    expect(shown()).toEqual(['9 Lives', 'Alpha', 'Beta', 'Bravo']);
    choose('State', 'all');

    choose('Sort by', 'year');
    expect(shown()).toEqual(['Beta', 'Alpha', '9 Lives', 'Bravo']);
    choose('Sort by', 'added');
    expect(shown()[0]).toBe('Alpha');
    choose('Sort by', 'size');
    expect(shown().slice(0, 2)).toEqual(['Beta', 'Alpha']);
  });

  it('jumps to a letter', async () => {
    await open();
    await screen.findByRole('listitem', { name: 'Alpha' });
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    const bar = within(screen.getByRole('navigation', { name: 'Jump to a letter' }));
    expect(bar.getAllByRole('button').map((button) => button.textContent)).toEqual(['#', 'A', 'B']);
    fireEvent.click(bar.getByRole('button', { name: 'B' }));
    expect(scroll.mock.contexts[0]).toBe(screen.getByRole('listitem', { name: 'Beta' }));
    choose('Sort by', 'year');
    expect(screen.queryByRole('navigation', { name: 'Jump to a letter' })).toBeNull();
  });

  it('offers other views and remembers the choice', async () => {
    await open();
    await screen.findByRole('listitem', { name: 'Alpha' });
    choose('View', 'overview');
    expect(screen.getByText('About Alpha')).toBeTruthy();
    choose('View', 'table');
    const rows = screen.getAllByRole('row').map((row) => row.textContent);
    expect(rows).toHaveLength(6);
    expect(rows[3]).toBe('BetaMovie2010HD● Monitored✓ Downloaded2.0 GiB');
    expect(window.localStorage.getItem('unifiarr.library')).toContain('"view":"table"');

    cleanup();
    stubBrowser('/library');
    await open();
    expect(await screen.findByRole('table')).toBeTruthy();
  });

  it('names the instances whose titles are missing', async () => {
    await open({ titles: [], unavailable: [{ instanceId: 'uhd', error: 'unreachable' }] });
    expect((await screen.findByRole('alert')).textContent).toBe('✗ Titles missing from: UHD');
  });

  it('reloads once after changes, and reports a failure', async () => {
    const answers = routes();
    const fetch = serve(answers);
    render(<App />);
    await screen.findByRole('listitem', { name: 'Alpha' });
    const calls = () => fetch.mock.calls.filter(([path]) => path.endsWith('library')).length;
    const before = calls();

    vi.useFakeTimers();
    answers['unified/library'] = () => answer({ error: 'internal' }, 500);
    act(() => FakeSocket.send('queue'));
    act(() => FakeSocket.send('series'));
    act(() => FakeSocket.send('movie'));
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(calls()).toBe(before + 1);
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong.');
  });

  it('keeps the newest answer and leaves when the session ends', async () => {
    const answers = routes();
    let late!: (response: Response) => void;
    answers['unified/library'] = () => new Promise((resolve) => (late = resolve));
    serve(answers);
    render(<App />);
    await screen.findByText('Loading…');
    const first = late;

    vi.useFakeTimers();
    answers['unified/library'] = () => answer({ titles: [], unavailable: [] });
    act(() => FakeSocket.send('series'));
    await act(() => vi.advanceTimersByTimeAsync(500));
    await act(async () => first(new Response(JSON.stringify({ titles, unavailable: [] }))));
    expect(screen.getByText('No title matches.')).toBeTruthy();

    vi.useRealTimers();
    answers['auth/session'] = () => answer({ setupRequired: false, user: null });
    answers['unified/library'] = () => answer({ error: 'unauthenticated' }, 401);
    act(() => FakeSocket.send('series'));
    await screen.findByRole('button', { name: 'Sign in' }, { timeout: 2000 });
  });

  it('formats sizes', () => {
    expect([0, 1023, 1536, 1024 ** 5].map(formatSize)).toEqual([
      '0 B',
      '1023 B',
      '1.5 KiB',
      '1024.0 TiB',
    ]);
  });
});
