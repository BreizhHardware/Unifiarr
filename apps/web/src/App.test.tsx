import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { translate } from './i18n';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const signedOut = { setupRequired: false, user: null };
const signedIn = { setupRequired: false, user: { name: 'admin', method: 'local' } };

function answer(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
}

// Answers each request with the next response.
function serve(...responses: (() => Promise<Response>)[]) {
  const fetch = vi.fn(() => responses.shift()!());
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

async function submit(button: string) {
  fireEvent.submit((await screen.findByRole('button', { name: button })).closest('form')!);
}

const status = async () => (await screen.findByRole('status')).textContent;

describe('App', () => {
  it.each([
    ['failing', () => answer({}, 500)],
    ['unreachable', () => Promise.reject(new Error('down'))],
  ])('reports a %s server', async (_name, response) => {
    serve(response);
    render(<App />);
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toBe('✗ Server unreachable'),
    );
  });

  it('creates the first account', async () => {
    const fetch = serve(
      () => answer({ setupRequired: true, user: null }),
      () => answer(signedIn),
    );
    render(<App />);
    fireEvent.change(await screen.findByLabelText(/Setup code/), { target: { value: 'abc' } });
    await submit('Create the account');

    expect(await status()).toBe('✓ Signed in as admin');
    expect(fetch).toHaveBeenLastCalledWith(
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
    serve(() => answer(signedOut), response);
    render(<App />);
    await submit('Sign in');
    expect((await screen.findByRole('alert')).textContent).toContain(message);
  });

  it('offers single sign-on and explains its failure', async () => {
    window.history.replaceState(null, '', '/?error=oidc_denied');
    serve(() => answer({ ...signedOut, oidc: true }));
    render(<App />);

    const link = await screen.findByRole('link', { name: 'Sign in with single sign-on' });
    expect(link.getAttribute('href')).toBe('/api/auth/oidc/login');
    expect(screen.getByRole('alert').textContent).toContain('not allowed');
    window.history.replaceState(null, '', '/');
  });

  it('fills in the demonstration account', async () => {
    serve(() => answer({ ...signedOut, demo: { username: 'demo', password: 'demo-password' } }));
    render(<App />);
    await screen.findByText(/sign in as demo with the password demo-password/);
    expect(screen.getByLabelText<HTMLInputElement>('Username').value).toBe('demo');
  });

  it('signs out', async () => {
    serve(
      () => answer(signedIn),
      () => answer(undefined, 204),
      () => answer(signedOut),
    );
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out' }));
    await screen.findByRole('button', { name: 'Sign in' });
  });

  it('keeps unknown placeholders', () => {
    expect(translate('signedInAs')).toBe('✓ Signed in as {name}');
  });
});
