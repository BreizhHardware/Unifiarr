import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { setLanguage, translate } from './i18n';
import en from './i18n/en.json';
import fr from './i18n/fr.json';

const signedOut = { setupRequired: false, user: null };
const signedIn = { setupRequired: false, user: { name: 'admin', method: 'local' } };

const healthy = {
  id: 'tv',
  name: 'TV',
  type: 'sonarr',
  reachable: true,
  version: '4.0',
  apiVersion: 'v3',
  realtime: true,
  issues: [],
};
const warned = { ...healthy, id: 'movies', name: 'Movies', type: 'radarr', realtime: false };
const instances = [
  healthy,
  { ...warned, issues: [{ source: 'a', type: 'warning', message: 'Disk full' }] },
  { ...warned, id: 'down', name: 'Down', reachable: false, error: 'unreachable' },
  { ...warned, id: 'denied', name: 'Denied', reachable: false, error: 'unauthorized' },
];

// The browser features jsdom lacks.
class FakeSocket {
  static last: FakeSocket;
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor(readonly url: string) {
    FakeSocket.last = this;
  }
  close() {
    this.onclose?.();
  }
}

beforeEach(() => {
  vi.stubGlobal('WebSocket', FakeSocket);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

function answer(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
}

type Routes = Record<string, () => Promise<Response>>;

// Answers by path; a route can be changed during a test.
function serve(routes: Routes) {
  const fetch = vi.fn((path: string, _init?: RequestInit) => routes[path.slice('/api/'.length)]!());
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const app = (health: unknown[] = instances): Routes => ({
  'auth/session': () => answer(signedIn),
  'unified/health': () => answer({ instances: health }),
});

async function submit(button: string) {
  fireEvent.submit((await screen.findByRole('button', { name: button })).closest('form')!);
}

const card = async (name: string) => within(await screen.findByRole('listitem', { name }));

describe('signing in', () => {
  it.each([
    ['failing', () => answer({}, 500)],
    ['unreachable', () => Promise.reject(new Error('down'))],
  ])('reports a %s server', async (_name, response) => {
    serve({ 'auth/session': response });
    render(<App />);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('✗ Server unreachable'),
    );
  });

  it('creates the first account', async () => {
    const fetch = serve({
      ...app(),
      'auth/session': () => answer({ setupRequired: true, user: null }),
      'auth/setup': () => answer(signedIn),
    });
    render(<App />);
    fireEvent.change(await screen.findByLabelText(/Setup code/), { target: { value: 'abc' } });
    await submit('Create the account');

    expect((await screen.findByRole('status')).textContent).toBe('✓ Signed in as admin');
    expect(fetch).toHaveBeenCalledWith(
      '/api/auth/setup',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ code: 'abc', username: '', password: '' }),
      }),
    );
  });

  it.each([
    [() => answer({ error: 'invalid_credentials' }, 401), 'Wrong username or password.'],
    [() => answer('not json', 502), 'Something went wrong.'],
    [() => Promise.resolve(new Response('<html>', { status: 502 })), 'Something went wrong.'],
    [() => Promise.reject(new Error('down')), 'Something went wrong.'],
  ])('explains a failed sign in', async (response, message) => {
    serve({ 'auth/session': () => answer(signedOut), 'auth/login': response });
    render(<App />);
    await submit('Sign in');
    expect((await screen.findByRole('alert')).textContent).toContain(message);
  });

  it('offers single sign-on and explains its failure', async () => {
    window.history.replaceState(null, '', '/?error=oidc_denied');
    serve({ 'auth/session': () => answer({ ...signedOut, oidc: true }) });
    render(<App />);

    const link = await screen.findByRole('link', { name: 'Sign in with single sign-on' });
    expect(link.getAttribute('href')).toBe('/api/auth/oidc/login');
    expect(screen.getByRole('alert').textContent).toContain('not allowed');
  });

  it('fills in the demonstration account', async () => {
    const demo = { username: 'demo', password: 'demo-password' };
    serve({ 'auth/session': () => answer({ ...signedOut, demo }) });
    render(<App />);
    await screen.findByText(/sign in as demo with the password demo-password/);
    expect(screen.getByLabelText<HTMLInputElement>('Username').value).toBe('demo');
  });
});

describe('layout', () => {
  it('shows the state of every instance', async () => {
    serve(app());
    render(<App />);

    expect((await card('TV')).getByText('✓ Healthy')).toBeTruthy();
    expect((await card('TV')).getByText('● Live updates')).toBeTruthy();
    expect((await card('Movies')).getByText('⚠ Warnings: 1')).toBeTruthy();
    expect((await card('Down')).getByText('✗ Unreachable')).toBeTruthy();
    expect((await card('Denied')).getByText('✗ API key refused')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe('✗ Unreachable: Down, Denied');
    expect(window.location.pathname).toBe('/system/status');
  });

  it.each([
    ['Movies', ['Version 4.0, API v3', 'Disk full']],
    ['TV', ['No warning.']],
    ['Down', ['No warning.']],
  ])('details %s in a modal', async (name, texts) => {
    serve(app());
    render(<App />);
    fireEvent.click((await card(name)).getByRole('button', { name: 'Details' }));

    const dialog = screen.getByRole('dialog', { name });
    for (const text of texts) expect(within(dialog).getByText(text)).toBeTruthy();
    fireEvent(dialog, new Event('close'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('refreshes on demand, on changes and after a lost connection', async () => {
    const routes = app([]);
    const fetch = serve(routes);
    render(<App />);
    await screen.findByText('No instance is configured.');
    const calls = () => fetch.mock.calls.filter(([path]) => path.endsWith('health')).length;

    const before = calls();
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    act(() => FakeSocket.last.onmessage!({ data: '{"name":"queue"}' }));
    act(() => FakeSocket.last.onmessage!({ data: '{"name":"health"}' }));
    expect(calls()).toBe(before + 2);

    vi.useFakeTimers();
    routes['unified/health'] = () => answer({ error: 'internal' }, 500);
    const lost = FakeSocket.last;
    act(() => lost.close());
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(FakeSocket.last).not.toBe(lost);
    expect(screen.getByRole('alert').textContent).toContain('Something went wrong.');
  });

  it('goes back to the sign-in page when the session ends', async () => {
    const routes = app();
    serve(routes);
    render(<App />);
    await card('TV');

    routes['auth/session'] = () => answer(signedOut);
    routes['unified/health'] = () => answer({ error: 'unauthenticated' }, 401);
    fireEvent.click(screen.getByRole('button', { name: /Refresh/ }));
    await screen.findByRole('button', { name: 'Sign in' });
  });

  it('navigates, changes the theme and signs out', async () => {
    const routes = app([]);
    serve({ ...routes, 'auth/logout': () => answer(undefined, 204) });
    vi.stubGlobal('fetch', (path: string) => {
      if (path.endsWith('logout')) {
        routes['auth/session'] = () => answer(signedOut);
        return answer(undefined, 204);
      }
      return routes[path.slice('/api/'.length)]!();
    });
    render(<App />);

    const menu = await screen.findByRole('button', { name: 'Menu' });
    fireEvent.click(menu);
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(screen.getByRole('link', { name: 'Library' }));
    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(screen.getByText('This section arrives in a later version.')).toBeTruthy();

    const theme = screen.getByRole<HTMLSelectElement>('combobox', { name: 'Theme' });
    fireEvent.change(theme, { target: { value: 'dark' } });
    expect(document.documentElement.dataset.theme).toBe('dark');
    fireEvent.change(theme, { target: { value: 'auto' } });
    expect(document.documentElement.dataset.theme).toBeUndefined();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('button', { name: 'Sign in' });
  });
});

describe('translations', () => {
  it('falls back to English', () => {
    setLanguage(['xx', 'fr-FR']);
    expect(document.documentElement.lang).toBe('fr');
    // Crowdin fills fr.json over time: what it lacks comes from English.
    const french: Partial<typeof en> = fr;
    for (const key of Object.keys(en) as (keyof typeof en)[]) {
      expect(translate(key)).toBe(french[key] ?? en[key]);
    }
    setLanguage(['xx']);
    expect(document.documentElement.lang).toBe('en');
    expect(translate('signedInAs')).toBe('✓ Signed in as {name}');
  });
});
