import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { savedLanguage } from './i18n';
import { answer, stubBrowser } from './test/fakes';

const copy = { apiVersion: 'v3', added: '', sizeOnDisk: 1, fileCount: 0, expectedCount: 1 };
const library = {
  titles: ['series', 'movie'].map((type, index) => ({
    key: type,
    type,
    title: type,
    sortTitle: type,
    year: 2000,
    overview: '',
    copies: [{ ...copy, id: 1, instanceId: index ? 'radarr' : 'sonarr', monitored: index === 0 }],
  })),
  unavailable: [],
};
const instance = (id: string, type: string, issue?: string) => ({
  id,
  name: id,
  type,
  apiVersion: type === 'prowlarr' ? 'v1' : 'v3',
  reachable: true,
  realtime: true,
  issues: issue ? [{ source: 's', type: issue, message: `${id} is ${issue}` }] : [],
});
const episodes = [1, 2].map((id) => ({
  id,
  seasonNumber: 1,
  episodeNumber: id,
  title: `Chapter ${id}`,
  overview: id === 1 ? 'What happens' : '',
  airDateUtc: id === 1 ? '2000-01-01T00:00:00Z' : undefined,
  monitored: true,
  hasFile: false,
  episodeFileId: 0,
}));
const collections = [
  ['Alpha', true, [true]],
  ['Beta', false, [false, false]],
  ['Gamma', false, [false]],
].map(([title, monitored, movies], index) => ({
  id: index,
  title,
  monitored,
  overview: `About ${String(title)}`,
  movies: (movies as boolean[]).map((isExisting, movie) => ({
    tmdbId: index * 10 + movie,
    title: 'Film',
    year: 2000,
    isExisting,
  })),
}));

// Answers whatever a screen reads, and remembers what it changes.
function server(health: object[]) {
  const sent: string[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const path = url.slice('/api/'.length).split('?')[0]!;
    if (init && init.method !== 'GET') {
      sent.push(`${init.method} ${path}`);
      return answer({});
    }
    if (path === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (path === 'unified/health') return answer({ instances: health });
    if (path === 'unified/library') return answer(library);
    if (path.endsWith('/indexer')) {
      const indexer = { id: 1, name: 'Demo Indexer', tags: [], fields: [], capabilities: {} };
      return answer([indexer]);
    }
    if (path.endsWith('/collection')) return answer(collections);
    if (path.endsWith('/series/1')) return answer({ id: 1, title: 'Show', monitored: true });
    if (path.endsWith('/episode')) return answer(episodes);
    if (path.endsWith('/system/status')) return answer({ appName: 'Sonarr' });
    if (path.endsWith('/command')) {
      return answer([
        { id: 1, name: 'RssSync', status: 'queued' },
        { id: 2, name: 'Backup', commandName: 'Backup now', status: 'queued' },
        { id: 3, name: 'Done', status: 'completed' },
      ]);
    }
    return answer([]);
  });
  return sent;
}

function open(path: string, health: object[] = [instance('sonarr', 'sonarr')]) {
  stubBrowser(path);
  const sent = server(health);
  render(<App />);
  return sent;
}

const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('library', () => {
  it('changes the monitoring and the columns', async () => {
    const sent = open('/library', [instance('sonarr', 'sonarr'), instance('radarr', 'radarr')]);
    await click('Stop monitoring series on sonarr');
    await click('Monitor movie on radarr');
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]).toBe('PUT instances/sonarr/api/v3/series/editor');
    expect(sent[1]).toBe('PUT instances/radarr/api/v3/movie/editor');
    fireEvent.change(screen.getByLabelText('View'), { target: { value: 'table' } });
    const year = screen.getByRole('checkbox', { name: 'Year' });
    fireEvent.click(year);
    expect(screen.queryByRole('columnheader', { name: 'Year' })).toBeNull();
    fireEvent.click(year);
    screen.getByRole('columnheader', { name: 'Year' });
  });
});

describe('shell', () => {
  it('counts the warnings, finds indexers and lists the shortcuts', async () => {
    open('/library', [
      instance('sonarr', 'sonarr', 'warning'),
      instance('prowlarr', 'prowlarr', 'error'),
    ]);
    const badge = await screen.findByRole('img', { name: 'The system has warnings' });
    expect(badge.textContent).toBe('✗2');
    const search = screen.getByRole<HTMLInputElement>('searchbox', { name: 'Find a title' });
    fireEvent.keyDown(document.body, { key: '/' });
    expect(document.activeElement).toBe(search);
    // Typing is not a shortcut, nor is a key with a modifier.
    fireEvent.keyDown(search, { key: '?' });
    fireEvent.keyDown(document.body, { key: '?', ctrlKey: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.change(search, { target: { value: 'demo' } });
    fireEvent.click(await screen.findByRole('link', { name: 'Demo Indexer' }));
    await waitFor(() => expect(window.location.pathname).toBe('/indexers/list'));
    fireEvent.keyDown(document.body, { key: '?' });
    const dialog = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
    fireEvent(dialog, new Event('close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('shows a lesser sign for warnings only', async () => {
    open('/library', [instance('sonarr', 'sonarr', 'warning')]);
    const badge = await screen.findByRole('img', { name: 'The system has warnings' });
    expect(badge.textContent).toBe('⚠1');
  });

  it('asks before unsaved changes are left', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    open('/collections');
    await screen.findByRole('link', { name: 'Library' });
    const form = document.body.appendChild(document.createElement('form'));
    form.dataset.guard = '';
    const field = form.appendChild(document.createElement('input'));
    const leave = () => fireEvent.click(screen.getByRole('link', { name: 'Library' }));
    const unload = () => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
    expect(unload()).toBe(false);
    // Outside a guarded form, nothing is at stake.
    fireEvent.input(document.body);
    // The screen shows before the guard listens: type until it has heard.
    await waitFor(() => {
      fireEvent.input(field);
      expect(unload()).toBe(true);
    });
    leave();
    expect(window.location.pathname).toBe('/collections');
    fireEvent.click(document.body);
    fireEvent.submit(form);
    expect(unload()).toBe(false);
    fireEvent.input(field);
    confirm.mockReturnValue(true);
    leave();
    expect(window.location.pathname).toBe('/library');
    expect(confirm).toHaveBeenCalledTimes(2);
    form.remove();
  });
});

describe('instance actions', () => {
  it('cancels a queued command', async () => {
    const sent = open('/system/tasks');
    await click('Cancel RssSync');
    await click('Cancel Backup now');
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[0]).toBe('DELETE instances/sonarr/api/v3/command/1');
    expect(screen.queryByRole('button', { name: 'Cancel Done' })).toBeNull();
  });

  it('restarts and shuts down an application, once confirmed', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const sent = open('/system/status');
    await click('Details');
    await click('Restart');
    expect(sent).toHaveLength(0);
    confirm.mockReturnValue(true);
    await click('Restart');
    await click('Shut down');
    await waitFor(() => expect(sent).toHaveLength(2));
    expect(sent).toContain('POST instances/sonarr/api/v3/system/shutdown');
  });
});

describe('screens', () => {
  it('opens the details of an episode', async () => {
    open('/series/sonarr/1');
    await click('Chapter 1');
    const dialog = screen.getByRole('dialog');
    within(dialog).getByText('What happens');
    fireEvent(dialog, new Event('close'));
    await click('Chapter 2');
    within(screen.getByRole('dialog')).getByText('No overview.');
  });

  it('sorts and filters the collections', async () => {
    open('/collections', [instance('radarr', 'radarr')]);
    await screen.findByText('About Alpha');
    const titles = () =>
      [...document.querySelectorAll('summary')].map((node) => node.textContent.split(' ')[0]);
    const pick = (label: string, value: string) =>
      fireEvent.change(screen.getByLabelText(label), { target: { value } });
    pick('Sort by', 'missing');
    expect(titles()).toEqual(['Beta', 'Gamma', 'Alpha']);
    pick('State', 'monitored');
    expect(titles()).toEqual(['Alpha']);
    pick('State', 'unmonitored');
    expect(titles()).toEqual(['Beta', 'Gamma']);
    pick('State', 'missing');
    expect(titles()).toEqual(['Beta', 'Gamma']);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Show overviews' }));
    expect(screen.queryByText('About Beta')).toBeNull();
  });
});

describe('language', () => {
  it('is chosen apart from the one of the system', async () => {
    open('/library');
    const choice = await screen.findByRole<HTMLSelectElement>('combobox', { name: 'Language' });
    expect(choice.value).toBe('auto');
    fireEvent.change(choice, { target: { value: 'fr' } });
    screen.getByRole('link', { name: 'Bibliothèque' });
    expect(savedLanguage()).toBe('fr');
    fireEvent.change(choice, { target: { value: 'auto' } });
    screen.getByRole('link', { name: 'Library' });
    expect(savedLanguage()).toBe('auto');
  });
});
