import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

const instance = (id: string, name: string, type: string) => ({
  id,
  name,
  type,
  reachable: true,
  apiVersion: 'v3',
  realtime: true,
  issues: [],
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

type Sent = [path: string, body: unknown];

function open(list: object[] | undefined, movies?: object[]) {
  stubBrowser('/discover');
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (init) {
      sent.push([route, JSON.parse(init.body as string)]);
      return answer([]);
    }
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances: list });
    if (route.endsWith('qualityprofile')) return answer([{ id: 2, name: 'HD' }]);
    if (!movies) return answer({ error: 'upstream_failed' }, 502);
    return answer(route.endsWith('rootfolder') ? [{ id: 1, path: '/m' }] : movies);
  });
  render(<App />);
  return sent;
}

const movie = (tmdbId: number, title: string, values: object = {}) => ({
  tmdbId,
  title,
  year: 2000,
  isExisting: false,
  isExcluded: false,
  isRecommendation: false,
  isTrending: false,
  isPopular: false,
  ...values,
});
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const tick = (name: string | RegExp) => fireEvent.click(screen.getByRole('checkbox', { name }));
const choose = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
const two = [instance('hd', 'HD', 'radarr'), instance('uhd', 'UHD', 'radarr')];

describe('discover', () => {
  it('filters, adds, excludes after a confirmation and refreshes the lists', async () => {
    const sent = open(two, [
      movie(1, 'One', { isRecommendation: true, remotePoster: 'https://x/t/p/original/a.jpg' }),
      movie(2, 'Two', { isTrending: true }),
      movie(3, 'Held', { isExisting: true }),
      movie(4, 'Gone', { isExcluded: true, lists: [1] }),
      movie(5, 'Five', { isPopular: true }),
    ]);
    await screen.findByRole('listitem', { name: 'One' });
    expect(screen.queryByRole('listitem', { name: 'Held' })).toBeNull();
    expect(screen.queryByRole('listitem', { name: 'Gone' })).toBeNull();
    for (const [source, title] of [
      ['recommendation', 'One'],
      ['trending', 'Two'],
      ['popular', 'Five'],
    ]) {
      choose('Source', source!);
      expect(screen.getByRole('listitem', { name: title! })).toBeTruthy();
    }
    choose('Source', 'list');
    expect(screen.getByText('Nothing found.')).toBeTruthy();
    tick('Show excluded');
    expect(screen.getByText('✗ Excluded')).toBeTruthy();
    choose('Source', 'all');

    click('Add selected (0)');
    click('Exclude selected');
    expect(sent).toHaveLength(0);
    tick(/One/);
    tick(/Two/);
    tick(/Two/);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Start a search' }));
    await screen.findByRole('option', { name: '/m' });
    click('Add selected (1)');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]![0]).toBe('instances/hd/api/v3/importlist/movie');
    expect(sent[0]![1]).toMatchObject([
      { tmdbId: 1, rootFolderPath: '/m', addOptions: { searchForMovie: true } },
    ]);

    tick(/Two/);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    click('Exclude selected');
    confirm.mockReturnValue(true);
    click('Exclude selected');
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual([
      'instances/hd/api/v3/exclusions/bulk',
      [{ tmdbId: 2, movieTitle: 'Two', movieYear: 2000 }],
    ]);
    click('Refresh lists');
    await waitFor(() => expect(sent).toHaveLength(3));
    choose('Instance', 'uhd');
    await screen.findByRole('listitem', { name: 'One' });
  });

  it('shows a page at a time', async () => {
    open(
      two.slice(0, 1),
      Array.from({ length: 31 }, (_, index) => movie(index, `M${index}`)),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Show more' }));
    expect(screen.getByRole('listitem', { name: 'M30' })).toBeTruthy();
    expect(screen.queryByRole('combobox', { name: 'Instance' })).toBeNull();
  });

  it('says when nothing can be read', async () => {
    open(two);
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
    cleanup();
    open([]);
    expect(await screen.findByText(/No instance/)).toBeTruthy();
  });
});
