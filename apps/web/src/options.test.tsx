import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = [status: number, body: unknown] | unknown;

const instance = (id: string, type: string, apiVersion: string) => ({
  id,
  name: id,
  type,
  apiVersion,
  reachable: true,
  realtime: true,
  issues: [],
});

function serve(routes: Record<string, Reply>, instances: unknown[]) {
  const sent: [string, string, unknown][] = [];
  stubBrowser('/');
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (url === '/api/unified/health') return answer({ instances });
    const route = url.replace(/^\/api\/instances\//, '');
    const method = init?.method ?? 'GET';
    if (method !== 'GET') sent.push([method, route, JSON.parse(init!.body as string)]);
    const reply = routes[`${method} ${route}`];
    if (Array.isArray(reply) && typeof reply[0] === 'number') return answer(reply[1], reply[0]);
    return reply === undefined ? answer({}, method === 'GET' ? 502 : 200) : answer(reply);
  });
  return sent;
}

const open = (path: string) => {
  window.history.pushState({}, '', path);
  render(<App />);
};
const section = (name: string) => within(screen.getByRole('region', { name }));

describe('options', () => {
  it('shows each value by its kind and saves what is not shown untouched', async () => {
    const naming = {
      id: 1,
      renameEpisodes: false,
      colonReplacementFormat: 4,
      multiEpisodeStyle: 0,
      standardEpisodeFormat: 'a',
      unknownSetting: 'kept',
    };
    const routes: Record<string, Reply> = {
      'GET s/api/v3/config/naming': naming,
      'GET s/api/v3/config/mediamanagement': { id: 1, recycleBinCleanupDays: 7, fileDate: 'none' },
      'GET s/api/v3/config/naming/examples': { singleEpisodeExample: 'Show 1x01', other: null },
    };
    const sent = serve(routes, [instance('s', 'sonarr', 'v3')]);
    open('/settings/media');
    await screen.findByText('Show 1x01');
    fireEvent.click(section('Naming examples').getByRole('button', { name: 'Refresh' }));
    const form = section('Naming');
    fireEvent.click(await form.findByRole('checkbox', { name: 'Rename episodes' }));
    fireEvent.change(form.getByRole('combobox', { name: 'Colon replacement format' }), {
      target: { value: '1' },
    });
    fireEvent.click(form.getByRole('button', { name: 'Save' }));
    await form.findByText('Saved.');
    expect(sent[0]).toEqual([
      'PUT',
      's/api/v3/config/naming/1',
      { ...naming, renameEpisodes: true, colonReplacementFormat: 1 },
    ]);

    const media = section('Media management');
    fireEvent.change(media.getByRole('spinbutton'), { target: { value: '3' } });
    routes['PUT s/api/v3/config/mediamanagement/1'] = [400, [{ errorMessage: 'Bad folder' }]];
    fireEvent.click(media.getByRole('button', { name: 'Save' }));
    await media.findByText('✗ Bad folder');
    routes['PUT s/api/v3/config/mediamanagement/1'] = [500, {}];
    fireEvent.click(media.getByRole('button', { name: 'Save' }));
    await media.findByText(/The request failed/);
    expect(sent.at(-1)![2]).toMatchObject({ recycleBinCleanupDays: 3, fileDate: 'none' });
  });

  it('asks before saving the general settings or resetting the key', async () => {
    const general = { id: 1, instanceName: 'Next', password: '********' };
    const sent = serve(
      {
        'GET n/api/v5/settings/general': general,
        'GET n/api/v5/settings/update': { id: 1, branch: 'main' },
      },
      [instance('n', 'sonarr', 'v5')],
    );
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/settings/general');
    await screen.findByRole('textbox', { name: 'Instance name' });
    expect((screen.getByLabelText('Password') as HTMLInputElement).type).toBe('password');
    const save = () => fireEvent.click(section('General').getByRole('button', { name: 'Save' }));
    save();
    fireEvent.click(screen.getByRole('button', { name: 'Reset API key' }));
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    save();
    fireEvent.click(screen.getByRole('button', { name: 'Reset API key' }));
    await waitFor(() =>
      expect(sent.map(([, route]) => route)).toEqual([
        'n/api/v5/settings/general/1',
        'n/api/v5/command',
      ]),
    );
  });

  it('shows only what the application has', async () => {
    serve({}, [instance('p', 'prowlarr', 'v1')]);
    open('/settings/general');
    await screen.findByRole('region', { name: 'Development' });
    expect(screen.queryByRole('region', { name: 'Updates' })).toBeNull();
    expect((await screen.findAllByRole('alert')).length).toBe(2);
    cleanup();
    serve({}, [instance('r', 'radarr', 'v3')]);
    open('/settings/options');
    await screen.findByRole('region', { name: 'Metadata' });
    fireEvent.click(screen.getByRole('link', { name: 'Interface' }));
    await screen.findByRole('region', { name: 'Interface' });
  });
});
