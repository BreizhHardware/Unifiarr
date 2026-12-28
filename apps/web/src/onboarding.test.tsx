import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { Onboarding, onboardingDone } from './Onboarding';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const show = (onChange = () => {}) =>
  render(
    <MemoryRouter>
      <Onboarding onChange={onChange} />
    </MemoryRouter>,
  );

describe('onboarding', () => {
  it('connects servers step by step', async () => {
    const connections: object[] = [];
    stubBrowser('/');
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      if (init) connections.push({ id: 'a', type: 'radarr', name: 'Films' });
      return answer({ connections });
    });
    const changed = vi.fn();
    show(changed);
    click('Get started');
    click('Back');
    click('Get started');
    screen.getByRole('button', { name: 'Do this later' });
    click('Add Radarr');
    const dialog = within(screen.getByRole('dialog'));
    expect(dialog.getByRole<HTMLSelectElement>('combobox', { name: 'Type' }).value).toBe('radarr');
    fireEvent.submit(dialog.getByRole('button', { name: 'Save' }).closest('form')!);
    await waitFor(() => expect(changed).toHaveBeenCalled());
    await screen.findByText('✓ Films');
    click('Add Sonarr');
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    click('Continue');
    expect(onboardingDone()).toBe(false);
    fireEvent.click(screen.getByRole('link', { name: 'Library' }));
    expect(onboardingDone()).toBe(true);
  });

  it('can be skipped, and says when the servers cannot be read', async () => {
    stubBrowser('/');
    vi.stubGlobal('fetch', () => answer({}, 500));
    show();
    click('Get started');
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('link', { name: 'Skip the assistant' }));
    expect(onboardingDone()).toBe(true);
  });

  it('opens on a new installation, and not once skipped', async () => {
    stubBrowser('/');
    const read: string[] = [];
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      read.push(url);
      if (url === '/api/auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
      if (url === '/api/unified/health') return answer({ instances: [] });
      return answer(init ? {} : { connections: [] });
    });
    window.history.pushState({}, '', '/library');
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Get started' }));
    click('Add Sonarr');
    const before = read.filter((url) => url === '/api/unified/health').length;
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.submit(dialog.getByRole('button', { name: 'Save' }).closest('form')!);
    // The rest of the application learns of the new server.
    await waitFor(() =>
      expect(read.filter((url) => url === '/api/unified/health').length).toBeGreaterThan(before),
    );
    cleanup();
    window.localStorage.setItem('onboardingDone', 'true');
    window.history.pushState({}, '', '/library');
    render(<App />);
    await screen.findByRole('status');
    expect(screen.queryByRole('button', { name: 'Get started' })).toBeNull();
  });
});
