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
const instances = [instance('tv', 'TV', 'sonarr'), instance('hd', 'HD', 'radarr')];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

type Sent = [method: string, path: string, body: unknown];

function open(path: string, reads: Record<string, unknown>) {
  stubBrowser(path);
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (init) {
      sent.push([init.method!, route, JSON.parse(init.body as string)]);
      return answer({});
    }
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances });
    if (route in reads) return answer(reads[route]);
    return /file|credit|alttitle|episode/.test(route)
      ? answer([])
      : answer({ error: 'upstream_failed' }, 502);
  });
  render(<App />);
  return sent;
}

const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const choose = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
const reads = (base: string, values: Record<string, unknown>) => ({
  [`${base}/qualityprofile`]: [
    { id: 1, name: 'SD' },
    { id: 2, name: 'HD' },
  ],
  [`${base}/rootfolder`]: [{ id: 1, path: '/new/' }],
  [`${base}/tag`]: [{ id: 5, label: 'kids' }],
  ...values,
});

describe('editing a title', () => {
  it('changes a series and moves it to a root folder', async () => {
    const base = 'instances/tv/api/v3';
    const series = {
      title: 'Show',
      qualityProfileId: 1,
      tags: [5],
      path: '/old/Show',
      seriesType: 'standard',
      seasonFolder: true,
    };
    const sent = open(
      '/series/tv/3',
      reads(base, {
        [`${base}/series/3`]: series,
        [`${base}/series/3/folder`]: { folder: 'Show' },
      }),
    );
    await click('Edit');
    await screen.findByRole('form', { name: 'Edit' });
    choose('Quality profile', '2');
    choose('Move to root folder', '/new/');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Move the files' }));
    await click('Save');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([
      'PUT',
      `${base}/series/3?moveFiles=true`,
      { ...series, qualityProfileId: 2, path: '/new/Show' },
    ]);
    await click('Edit');
    expect(screen.queryByRole('form', { name: 'Edit' })).toBeNull();
  });

  it('changes a movie, keeping its folder', async () => {
    const base = 'instances/hd/api/v3';
    const movie = { title: 'Film', runtime: 1, qualityProfileId: 2, path: '/m/Film' };
    const sent = open(
      '/movie/hd/3',
      reads(base, { [`${base}/movie/3`]: movie, [`${base}/tag`]: [] }),
    );
    await click('Edit');
    await screen.findByRole('form', { name: 'Edit' });
    choose('Minimum availability', 'released');
    await click('Save');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([
      'PUT',
      `${base}/movie/3?moveFiles=false`,
      { ...movie, tags: [], minimumAvailability: 'released' },
    ]);
  });

  it('says when the choices cannot be read', async () => {
    open('/movie/hd/3', { 'instances/hd/api/v3/movie/3': { title: 'Film', runtime: 1 } });
    await click('Edit');
    expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  });
});

describe('collections', () => {
  const base = 'instances/hd/api/v3';
  const collection = (id: number, title: string) => ({ id, title, monitored: false, movies: [] });

  it('edits several at once and refreshes them', async () => {
    const sent = open(
      '/collections',
      reads(base, { [`${base}/collection`]: [collection(1, 'One'), collection(2, 'Two')] }),
    );
    await screen.findByText('Edit selected (0)');
    const box = (name: string) =>
      screen.getByRole('checkbox', { name: `Select ${name}`, hidden: true });
    fireEvent.click(box('One'));
    fireEvent.click(box('Two'));
    fireEvent.click(box('Two'));
    await screen.findByRole('option', { name: 'HD' });
    await screen.findByRole('option', { name: '/new/' });
    choose('Monitor collection', 'yes');
    choose('Monitor movies', 'no');
    await click('Edit selected (1)');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual([
      'PUT',
      `${base}/collection`,
      { collectionIds: [1], monitored: true, monitorMovies: false },
    ]);
    choose('Quality profile', '2');
    choose('Root folder', '/new/');
    choose('Minimum availability', 'announced');
    choose('Start a search', 'yes');
    await click('Edit selected (1)');
    await click('Refresh collections');
    await waitFor(() => expect(sent).toHaveLength(3));
    expect(sent[1]![2]).toMatchObject({
      qualityProfileId: 2,
      rootFolderPath: '/new/',
      minimumAvailability: 'announced',
      searchOnAdd: true,
    });
    expect(sent[2]![2]).toEqual({ name: 'RefreshCollections' });
  });
});
