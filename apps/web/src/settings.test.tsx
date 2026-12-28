import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = [status: number, body: unknown] | unknown;
type Sent = [method: string, route: string, body: unknown];

const instance = (id: string, name: string, type: string, apiVersion: string) => ({
  id,
  name,
  type,
  apiVersion,
  reachable: true,
  realtime: true,
  issues: [],
});

const client = {
  id: 1,
  name: 'Client',
  implementationName: 'Sabnzbd',
  enable: true,
  priority: 1,
  removeCompletedDownloads: false,
  tags: [1],
  fields: [
    { name: 'host', label: 'Host', type: 'textbox', value: 'h' },
    { name: 'password', label: 'Password', type: 'password', value: '********' },
    { name: 'secretless', label: 'Hidden one', type: 'hidden', value: 'kept' },
    { name: 'deep', label: 'Deep', type: 'number', value: 2, advanced: true },
  ],
};
const list = {
  id: 2,
  name: 'List',
  implementationName: 'Custom',
  enableAutomaticAdd: true,
  shouldMonitor: 'all',
  qualityProfileId: 1,
  rootFolderPath: '/tv',
  tags: [],
  fields: [],
};

// Serves the instances and whatever the routes say, and records what is sent.
function serve(routes: Record<string, Reply>, instances: unknown[]) {
  const sent: Sent[] = [];
  stubBrowser('/');
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (url === '/api/unified/health') return answer({ instances });
    const route = url.replace(/^\/api\/instances\//, '');
    const method = init?.method ?? 'GET';
    if (method !== 'GET') {
      sent.push([method, route, init?.body ? JSON.parse(init.body as string) : undefined]);
    }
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
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const dialog = () => within(screen.getByRole('dialog'));
const sonarr = instance('s', 'Sonarr', 'sonarr', 'v3');

describe('provider settings', () => {
  const base = 's/api/v3';
  const routes = {
    [`GET ${base}/downloadclient`]: [client],
    [`GET ${base}/tag`]: [{ id: 1, label: 'fav' }],
    [`GET ${base}/downloadclient/schema`]: [
      {
        ...client,
        id: 0,
        name: '',
        presets: [{ ...client, name: 'Ready made', fields: [] }],
      },
    ],
  };

  it('lists, edits, clones, tests and deletes', async () => {
    const sent = serve(routes, [sonarr]);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/settings/downloadclients');
    expect((await screen.findByRole('row', { name: /Client/ })).textContent).toContain('fav');

    click('Delete Client');
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    click('Delete Client');
    await waitFor(() =>
      expect(sent.at(-1)).toEqual(['DELETE', `${base}/downloadclient/1`, undefined]),
    );

    click('Edit Client');
    await dialog().findByLabelText('Host');
    expect(dialog().queryByLabelText('Hidden one')).toBeNull();
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Show advanced settings' }));
    fireEvent.change(dialog().getByLabelText('Deep'), { target: { value: '5' } });
    fireEvent.click(dialog().getByRole('button', { name: 'Test' }));
    await dialog().findByText('✓ The test passed.');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sent.at(-1)![0]).toBe('PUT');
    expect(sent.at(-1)![2]).toMatchObject({
      enable: true,
      priority: 1,
      removeCompletedDownloads: false,
      tags: [1],
      fields: [{ value: 'h' }, { value: '********' }, { value: 'kept' }, { value: 5 }],
    });

    // A copy does not take the secrets along.
    click('Clone Client');
    expect(((await dialog().findByLabelText('Password')) as HTMLInputElement).value).toBe('');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent.at(-1)![0]).toBe('POST'));
    expect(sent.at(-1)![2]).toMatchObject({ id: 0, name: 'Client - Copy' });
  });

  it('adds from a definition or a preset', async () => {
    serve(
      {
        ...routes,
        [`POST ${base}/downloadclient/test`]: [400, [{ errorMessage: 'No route' }]],
        [`POST ${base}/downloadclient`]: [400, {}],
      },
      [sonarr],
    );
    open('/settings/downloadclients');
    await screen.findByRole('row', { name: /Client/ });
    click('Add');
    fireEvent.click(await dialog().findByRole('button', { name: 'Sabnzbd' }));
    await dialog().findByLabelText('Host');
    fireEvent.click(dialog().getByRole('button', { name: 'Test' }));
    await dialog().findByText('✗ No route');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await dialog().findByText('✗ The request failed. Check the server logs.');
    fireEvent.click(dialog().getByRole('button', { name: 'Close' }));
    click('Add');
    fireEvent.click(await dialog().findByRole('button', { name: /Ready made/ }));
    expect(
      ((await dialog().findByRole('textbox', { name: 'Name' })) as HTMLInputElement).value,
    ).toBe('Ready made');
  });

  it('closes each dialog without sending anything', async () => {
    const sent = serve(routes, [sonarr]);
    open('/settings/downloadclients');
    await screen.findByRole('row', { name: /Client/ });
    fireEvent.click(screen.getByRole('checkbox', { name: /Client/ }));
    for (const button of ['Add', 'Edit Client', 'Edit selected (1)']) {
      click(button);
      // jsdom does not close a dialog by itself.
      fireEvent(await screen.findByRole('dialog'), new Event('close'));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    }
    expect(sent).toEqual([]);
  });

  it('tests them all and changes or deletes several', async () => {
    const answers: Record<string, Reply> = { ...routes };
    const sent = serve(answers, [sonarr]);
    vi.stubGlobal('confirm', () => true);
    open('/settings/downloadclients');
    await screen.findByRole('row', { name: /Client/ });

    answers[`POST ${base}/downloadclient/testall`] = [{ id: 1, validationFailures: [] }];
    click('Test all');
    await screen.findByText('The test passed.', { exact: false });
    answers[`POST ${base}/downloadclient/testall`] = [
      400,
      [
        { id: 1, validationFailures: [{}] },
        { id: 9, validationFailures: [{}] },
      ],
    ];
    click('Test all');
    await screen.findByText(/Client, 9/);
    answers[`POST ${base}/downloadclient/testall`] = [500, {}];
    click('Test all');
    await screen.findByText('✗ The request failed. Check the server logs.');

    fireEvent.click(screen.getByRole('checkbox', { name: /Client/ }));
    click('Edit selected (1)');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent.at(-1)![2]).toEqual({ ids: [1] }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('checkbox', { name: /Client/ }));
    click('Edit selected (1)');
    await dialog().findByRole('option', { name: 'fav' });
    const pick = (name: string, value: string) =>
      fireEvent.change(dialog().getByRole('combobox', { name }), { target: { value } });
    pick('Enabled', 'false');
    fireEvent.change(dialog().getByRole('spinbutton'), { target: { value: '7' } });
    pick('Apply tags', 'add');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sent.at(-1)![2]).toEqual({
        ids: [1],
        enable: false,
        priority: 7,
        tags: [],
        applyTags: 'add',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(screen.getByRole('checkbox', { name: /Client/ }));
    click('Delete selected (1)');
    await waitFor(() =>
      expect(sent.at(-1)).toEqual(['DELETE', `${base}/downloadclient/bulk`, { ids: [1] }]),
    );
  });

  it('offers the profiles and folders of the instance', async () => {
    const sent = serve(
      {
        [`GET ${base}/importlist`]: [list],
        [`GET ${base}/tag`]: [],
        [`GET ${base}/qualityprofile`]: [
          { id: 1, name: 'Any' },
          { id: 2, name: 'HD' },
        ],
        [`GET ${base}/rootfolder`]: [{ id: 1, path: '/tv' }],
      },
      [sonarr],
    );
    open('/settings/importlists');
    expect((await screen.findByRole('row', { name: /List/ })).textContent).toContain(
      'Monitor: all',
    );
    click('Edit List');
    fireEvent.change(await dialog().findByRole('combobox', { name: 'Quality profile' }), {
      target: { value: '2' },
    });
    await dialog().findByRole('option', { name: '/tv' });
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sent.at(-1)![2]).toMatchObject({
        qualityProfileId: 2,
        rootFolderPath: '/tv',
        shouldMonitor: 'all',
        enableAutomaticAdd: true,
      }),
    );
  });

  it('uses the connections of Sonarr v5 and shows only supported triggers', async () => {
    serve(
      {
        'n/api/v5/connection': [],
        'GET n/api/v5/connection': [
          { id: 1, name: 'Hook', onGrab: true, supportsOnGrab: true, onRename: true, fields: [] },
        ],
      },
      [instance('n', 'Next', 'sonarr', 'v5'), sonarr],
    );
    open('/settings/connections');
    const row = await screen.findByRole('row', { name: /Hook/ });
    expect(row.textContent).toContain('On grab');
    expect(row.textContent).not.toContain('On rename');
    fireEvent.change(screen.getByRole('combobox', { name: 'Instance' }), {
      target: { value: 's' },
    });
    await screen.findByText(/Something went wrong/);
  });

  it('says when there is nothing, or no instance', async () => {
    serve({ 'GET p/api/v1/indexerproxy': [], 'GET p/api/v1/tag': [] }, [
      instance('p', 'Prowlarr', 'prowlarr', 'v1'),
    ]);
    open('/settings/proxies');
    await screen.findByText('Nothing is configured yet.');
    fireEvent.click(screen.getByRole('link', { name: 'Import lists' }));
    await screen.findByText('No instance is configured.');
  });
});

describe('tags', () => {
  const base = 's/api/v3';

  it('are listed with their uses, added and deleted', async () => {
    const sent = serve(
      {
        [`GET ${base}/tag/detail`]: [
          { id: 1, label: 'fav', seriesIds: [1, 2], notificationIds: [] },
        ],
      },
      [sonarr],
    );
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/settings/tags');
    await screen.findByText(/Used by 2/);
    click('Delete fav');
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    click('Delete fav');
    await waitFor(() => expect(sent.at(-1)).toEqual(['DELETE', `${base}/tag/1`, undefined]));
    const name = screen.getByRole('textbox', { name: 'Tag name' });
    fireEvent.change(name, { target: { value: 'new' } });
    fireEvent.submit(name.closest('form')!);
    await waitFor(() => expect(sent.at(-1)).toEqual(['POST', `${base}/tag`, { label: 'new' }]));
  });

  it('report a failure', async () => {
    serve({}, [sonarr]);
    open('/settings/tags');
    await screen.findByRole('alert');
  });
});

describe('the servers tab', () => {
  it('reads the health again once a server is added', async () => {
    serve({ 'GET /api/connections': { connections: [] } }, [sonarr]);
    open('/settings/servers');
    fireEvent.click(await screen.findByRole('button', { name: 'Add a server' }));
    // Closed without saving, as with Escape.
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    click('Add a server');
    fireEvent.submit(dialog().getByRole('button', { name: 'Save' }).closest('form')!);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
