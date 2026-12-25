import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

function open(working: boolean) {
  stubBrowser('/calendar');
  const sent: string[] = [];
  let enabled = false;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances: [] });
    if (route !== 'calendar-feed') return answer({ entries: [], unavailable: [] });
    if (!working) return answer({ error: 'internal' }, 500);
    if (!init) return answer({ enabled });
    sent.push(init.method!);
    enabled = init.method === 'POST';
    return answer({ token: 'secret-token', enabled });
  });
  render(<App />);
  return sent;
}

const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const link = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Link' });

describe('the iCal feed', () => {
  it('creates, replaces and disables the link', async () => {
    const sent = open(true);
    await click('iCal feed');
    await click('Create a link');
    await waitFor(() =>
      expect(link().value).toBe('http://localhost:3000/feed/calendar.ics?token=secret-token'),
    );
    fireEvent.focus(link());
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('checkbox', { name: /unmonitored/i }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'All day events' }));
    expect(link().value).toContain('&unmonitored=true&asAllDay=true');

    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await click('Replace the link');
    await click('Disable the link');
    expect(sent).toEqual(['POST']);
    confirm.mockReturnValue(true);
    await click('Replace the link');
    await waitFor(() => expect(sent).toEqual(['POST', 'POST']));
    await click('Disable the link');
    await screen.findByText('○ No link is active.');
    expect(screen.queryByRole('textbox', { name: 'Link' })).toBeNull();
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('says when the state cannot be read', async () => {
    open(false);
    await click('iCal feed');
    expect((await screen.findByRole('alert')).textContent).toContain('✗');
  });
});
