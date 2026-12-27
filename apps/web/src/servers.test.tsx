import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { ServersPage } from './ServersPage';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const server = (id: string, type: string, file = false) => ({
  id,
  type,
  name: id.toUpperCase(),
  url: `http://${id}`,
  file,
});

// Answers the list, then every write with what is queued for it.
function serve(list: unknown, ...replies: [number, unknown][]) {
  const sent: [string, unknown][] = [];
  stubBrowser('/');
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (!init) return list ? answer({ connections: list }) : answer({}, 500);
    sent.push([`${init.method} ${url}`, init.body && JSON.parse(init.body as string)]);
    const [status, body] = replies.shift()!;
    return status === 204 ? Promise.resolve(new Response(null, { status })) : answer(body, status);
  });
  return sent;
}

const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('servers', () => {
  it('says when the servers cannot be read', async () => {
    serve(undefined);
    render(<ServersPage onChange={() => {}} />);
    await screen.findByRole('alert');
  });

  it('adds a server after trying it', async () => {
    const sent = serve(
      [server('s', 'sonarr', true), server('r', 'radarr')],
      [200, { reachable: false, error: 'unauthorized', version: '' }],
      [200, { reachable: true, error: '', version: '4.0' }],
      [400, { error: 'bazarr_handles' }],
      [200, {}],
    );
    const changed = vi.fn();
    render(<ServersPage onChange={changed} />);
    await screen.findByText('Set in the configuration file');
    click('Add a server');
    type('Type', 'bazarr');
    type('Name', 'Subs');
    type('Address', 'http://bazarr');
    type('API key', 'key');
    type('Subtitles of this Sonarr', 's');
    click('Test');
    await screen.findByText(/The API key is refused/);
    click('Test');
    await screen.findByText(/version 4\.0/);
    click('Save');
    await screen.findByText(/Choose the Sonarr/);
    click('Save');
    await waitFor(() => expect(changed).toHaveBeenCalled());
    expect(sent.at(-1)).toEqual([
      'POST /api/connections',
      {
        type: 'bazarr',
        name: 'Subs',
        url: 'http://bazarr',
        apiKey: 'key',
        sonarr: 's',
        radarr: '',
      },
    ]);
  });

  it('changes and removes a server', async () => {
    const sent = serve(
      [server('r', 'radarr')],
      [200, {}],
      [409, { error: 'in_use' }],
      [204, undefined],
    );
    const changed = vi.fn();
    render(<ServersPage onChange={changed} />);
    await screen.findByText('R');
    click('Edit');
    type('Name', 'Films');
    click('Save');
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));
    expect(sent[0]![0]).toBe('PUT /api/connections/r');
    click('Edit');
    click('Close');
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    click('Delete');
    expect(sent).toHaveLength(1);
    confirm.mockReturnValue(true);
    click('Delete');
    await screen.findByText(/A Bazarr uses this server/);
    click('Delete');
    await waitFor(() => expect(changed).toHaveBeenCalledTimes(2));
  });
});
