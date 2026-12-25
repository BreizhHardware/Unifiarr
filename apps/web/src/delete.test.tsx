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
  vi.restoreAllMocks();
  window.localStorage.clear();
});

function open(path: string, reads: Record<string, unknown>) {
  stubBrowser(path);
  const sent: string[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (init?.method === 'DELETE') {
      sent.push(route);
      // The applications answer a deletion with nothing.
      return answer(undefined);
    }
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances });
    if (route in reads) return answer(reads[route]);
    return answer([]);
  });
  render(<App />);
  return sent;
}

const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));

describe('deleting', () => {
  it('keeps the files of a title unless asked, and can be cancelled', async () => {
    const sent = open('/series/tv/3', {
      'instances/tv/api/v3/series/3': { title: 'Show' },
    });
    await click('Delete');
    await click('Cancel');
    expect(screen.queryByRole('form', { name: 'Delete' })).toBeNull();
    await click('Delete');
    await click('Confirm deletion');
    await waitFor(() => expect(window.location.pathname).toBe('/library'));
    expect(sent).toEqual([
      'instances/tv/api/v3/series/3?deleteFiles=false&addImportListExclusion=false',
    ]);
  });

  it('deletes a movie with its files and excludes it', async () => {
    const sent = open('/movie/hd/4', {
      'instances/hd/api/v3/movie/4': { title: 'Film', runtime: 1 },
    });
    await click('Delete');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Delete files' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Add to the import exclusions' }));
    await click('Confirm deletion');
    await waitFor(() =>
      expect(sent).toEqual([
        'instances/hd/api/v3/movie/4?deleteFiles=true&addImportExclusion=true',
      ]),
    );
  });

  it('confirms before deleting a file of a movie', async () => {
    const sent = open('/movie/hd/4', {
      'instances/hd/api/v3/movie/4': { title: 'Film', runtime: 1 },
      'instances/hd/api/v3/moviefile?movieId=4': [{ id: 9, relativePath: 'Film.mkv', size: 1 }],
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await click('Delete file');
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    await click('Delete file');
    await waitFor(() => expect(sent).toEqual(['instances/hd/api/v3/moviefile/9']));
  });

  it('confirms before deleting a file of an episode', async () => {
    const sent = open('/series/tv/3', {
      'instances/tv/api/v3/series/3': { title: 'Show' },
      'instances/tv/api/v3/episode?seriesId=3': [
        { id: 1, seasonNumber: 1, episodeNumber: 2, title: 'One', hasFile: true, episodeFileId: 8 },
      ],
      'instances/tv/api/v3/episodefile?seriesId=3': [{ id: 8, relativePath: 'One.mkv', size: 1 }],
    });
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await click('Delete the file of episode 2');
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    await click('Delete the file of episode 2');
    await waitFor(() => expect(sent).toEqual(['instances/tv/api/v3/episodefile/8']));
  });
});
