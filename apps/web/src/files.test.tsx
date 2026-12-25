import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

const instance = (id: string, type: string) => ({
  id,
  name: id,
  type,
  reachable: true,
  apiVersion: 'v3',
  realtime: true,
  issues: [],
});
const instances = [instance('tv', 'sonarr'), instance('hd', 'radarr')];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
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
    return /rename|language|indexerflag|schema/.test(route)
      ? answer({ error: 'upstream_failed' }, 502)
      : answer([]);
  });
  render(<App />);
  return sent;
}

const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));

const choices = (base: string, flags: object[]) => ({
  [`${base}/qualityprofile/schema`]: {
    items: [{ items: [{ quality: { id: 3, name: 'HD' }, items: [] }] }],
  },
  [`${base}/language`]: [
    { id: -2, name: 'Original' },
    { id: 2, name: 'French' },
  ],
  [`${base}/indexerflag`]: flags,
});

function pick(name: string, value: string) {
  const list = screen.getByRole<HTMLSelectElement>('listbox', { name });
  for (const option of list.options) option.selected = option.value === value;
}

describe('managing files', () => {
  it('changes only what is filled in, then deletes', async () => {
    const base = 'instances/hd/api/v3';
    const sent = open('/movie/hd/4', {
      [`${base}/movie/4`]: { title: 'Film', runtime: 1 },
      [`${base}/moviefile?movieId=4`]: [
        {
          id: 9,
          relativePath: 'Film.mkv',
          size: 1,
          quality: { quality: { id: 1, name: 'SD' }, revision: { version: 2 } },
          languages: [{ id: 1, name: 'English' }],
          releaseGroup: 'OLD',
        },
      ],
      ...choices(base, [
        { id: 1, name: 'Freeleech' },
        { id: 4, name: 'Internal' },
      ]),
    });
    await click('Manage files');
    const box = await screen.findByRole('checkbox', { name: 'Film.mkv' });
    fireEvent.click(box);
    fireEvent.click(box);
    fireEvent.click(box);
    expect(screen.queryByRole('option', { name: 'Original' })).toBeNull();
    await click('Change selected (1)');
    await waitFor(() => expect(sent).toEqual([['PUT', `${base}/moviefile/bulk`, [{ id: 9 }]]]));

    fireEvent.change(screen.getByRole('combobox', { name: 'Quality' }), { target: { value: '3' } });
    pick('Languages', '2');
    pick('Indexer flags', '4');
    fireEvent.change(screen.getByRole('textbox', { name: 'Release group' }), {
      target: { value: 'NEW' },
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Edition' }), {
      target: { value: 'Cut' },
    });
    await click('Change selected (1)');
    await waitFor(() =>
      expect(sent[1]![2]).toEqual([
        {
          id: 9,
          quality: { quality: { id: 3, name: 'HD' }, revision: { version: 2 } },
          languages: [{ id: 2, name: 'French' }],
          indexerFlags: 4,
          releaseGroup: 'NEW',
          edition: 'Cut',
        },
      ]),
    );

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await click('Delete selected');
    expect(sent).toHaveLength(2);
    confirm.mockReturnValue(true);
    await click('Delete selected');
    await waitFor(() =>
      expect(sent[2]).toEqual(['DELETE', `${base}/moviefile/bulk`, { movieFileIds: [9] }]),
    );
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('deletes episode files, and says when there is none or it cannot read them', async () => {
    const base = 'instances/tv/api/v3';
    const sent = open('/series/tv/3', {
      [`${base}/series/3`]: { title: 'Show' },
      [`${base}/episodefile?seriesId=3`]: [{ id: 8, relativePath: 'One.mkv', size: 1 }],
      ...choices(base, []),
    });
    await click('Manage files');
    fireEvent.click(await screen.findByRole('checkbox', { name: 'One.mkv' }));
    expect(screen.queryByRole('textbox', { name: 'Edition' })).toBeNull();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await click('Delete selected');
    await waitFor(() =>
      expect(sent).toEqual([['DELETE', `${base}/episodefile/bulk`, { episodeFileIds: [8] }]]),
    );
    cleanup();

    open('/series/tv/4', { [`${base}/series/4`]: { title: 'Show' }, ...choices(base, []) });
    await click('Manage files');
    expect(await screen.findByText('There is no file.')).toBeTruthy();
    cleanup();

    open('/series/tv/5', { [`${base}/series/5`]: { title: 'Show' } });
    await click('Manage files');
    expect((await screen.findByRole('alert')).textContent).toContain('✗');
  });
});

describe('renaming files', () => {
  it('previews, then renames the files left checked', async () => {
    const base = 'instances/tv/api/v3';
    const sent = open('/series/tv/3', {
      [`${base}/series/3`]: { title: 'Show' },
      [`${base}/rename?seriesId=3`]: [
        { episodeFileId: 8, existingPath: 'a.mkv', newPath: 'A.mkv' },
        { episodeFileId: 9, existingPath: 'b.mkv', newPath: 'B.mkv' },
      ],
    });
    await click('Rename files');
    const second = await screen.findByRole('checkbox', { name: /b\.mkv/ });
    fireEvent.click(second);
    await click('Rename');
    await waitFor(() =>
      expect(sent).toEqual([
        ['POST', `${base}/command`, { name: 'RenameFiles', seriesId: 3, files: [8] }],
      ]),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: /a\.mkv/ }));
    await click('Rename');
    expect(sent).toHaveLength(1);
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says when nothing needs a new name or the preview fails', async () => {
    const base = 'instances/hd/api/v3';
    open('/movie/hd/4', {
      [`${base}/movie/4`]: { title: 'Film', runtime: 1 },
      [`${base}/rename?movieId=4`]: [],
    });
    await click('Rename files');
    expect(await screen.findByText(/already named/)).toBeTruthy();
    cleanup();
    open('/movie/hd/5', { [`${base}/movie/5`]: { title: 'Film', runtime: 1 } });
    await click('Rename files');
    expect((await screen.findByRole('alert')).textContent).toContain('✗');
  });
});
