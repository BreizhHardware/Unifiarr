import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = [status: number, body: unknown] | unknown;

const sonarr = {
  id: 's',
  name: 'Sonarr',
  type: 'sonarr',
  apiVersion: 'v3',
  reachable: true,
  realtime: true,
  issues: [],
};
const base = 's/api/v3';

function serve(routes: Record<string, Reply>, instances: unknown[] = [sonarr]) {
  const sent: [string, string, unknown][] = [];
  stubBrowser('/');
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (url === '/api/unified/health') return answer({ instances });
    const route = url.replace(/^\/api\/instances\//, '').replace(/^\/api\//, '');
    const method = init?.method ?? 'GET';
    if (method !== 'GET') {
      const body = typeof init?.body === 'string' ? JSON.parse(init.body) : init?.body;
      sent.push([method, route, body]);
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

describe('system', () => {
  it('lists the tasks and runs one', async () => {
    const sent = serve({
      [`GET ${base}/system/task`]: [
        { id: 1, name: 'Sync', taskName: 'RssSync', interval: 15, lastExecution: '2030-01-01' },
      ],
      [`GET ${base}/command`]: [{ id: 2, name: 'x', commandName: 'Rss', status: 'completed' }],
    });
    open('/system/tasks');
    await screen.findByRole('cell', { name: 'completed' });
    click('Run Sync');
    await waitFor(() => expect(sent).toEqual([['POST', `${base}/command`, { name: 'RssSync' }]]));
  });

  it('backs up, restores and deletes, always after a confirmation', async () => {
    const routes: Record<string, Reply> = {
      [`GET ${base}/system/backup`]: [{ id: 3, name: 'b.zip', type: 'manual', time: '2030-01-01' }],
    };
    const sent = serve(routes);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/system/backups');
    await screen.findByRole('cell', { name: 'b.zip' });
    const input = screen.getByLabelText('Restore a backup file');
    const file = new File(['x'], 'mine.zip');
    const choose = () => fireEvent.change(input, { target: { files: [file] } });
    click('Restore b.zip');
    click('Delete b.zip');
    choose();
    fireEvent.change(input, { target: { files: [] } });
    expect(sent).toEqual([]);

    confirm.mockReturnValue(true);
    click('Back up now');
    click('Restore b.zip');
    click('Delete b.zip');
    await waitFor(() =>
      expect(sent.map(([method, route]) => `${method} ${route}`)).toEqual([
        `POST ${base}/command`,
        `POST ${base}/system/backup/restore/3`,
        `DELETE ${base}/system/backup/3`,
      ]),
    );
    choose();
    await screen.findByText(/Restore started/);
    expect(sent.at(-1)![1]).toBe(`${base}/system/backup/restore/upload`);
    routes[`POST ${base}/system/backup/restore/upload`] = [500, {}];
    choose();
    await screen.findByText(/The request failed/);
  });

  it('shows the updates and installs after a confirmation', async () => {
    const sent = serve({
      [`GET ${base}/update`]: [
        {
          version: '2',
          releaseDate: '2030-01-01',
          installable: true,
          latest: true,
          changes: { new: ['Feature'], fixed: ['Bug'] },
        },
        { version: '1', releaseDate: '2029-01-01', installed: true },
      ],
    });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/system/updates');
    await screen.findByText('New: Feature');
    click('Install');
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    click('Install');
    await waitFor(() => expect(sent[0]![2]).toEqual({ name: 'ApplicationUpdate' }));
  });

  it('filters, pages and clears the events', async () => {
    const page = (number: number, level = '') =>
      `GET ${base}/log?page=${number}&pageSize=50&sortKey=time&sortDirection=descending${level}`;
    const record = (id: number, level: string) => ({
      id,
      time: '2030-01-01',
      level,
      logger: 'L',
      message: `m${id}`,
    });
    const sent = serve({
      [page(1)]: { totalRecords: 60, records: [record(1, 'error'), record(2, 'info')] },
      [page(2)]: { totalRecords: 60, records: [record(3, 'warn')] },
      [page(1, '&level=warn')]: { totalRecords: 1, records: [record(4, 'warn')] },
    });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/system/events');
    await screen.findByRole('cell', { name: '✗ error' });
    click('Next ›');
    await screen.findByRole('cell', { name: 'm3' });
    fireEvent.change(screen.getByRole('combobox', { name: 'Level' }), {
      target: { value: 'warn' },
    });
    await screen.findByRole('cell', { name: 'm4' });
    click('Refresh');
    click('Clear events');
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    click('Clear events');
    await waitFor(() => expect(sent[0]![2]).toEqual({ name: 'ClearLog' }));
  });

  it('shows the log files and deletes them after a confirmation', async () => {
    const files = [{ id: 1, filename: 'app.txt', lastWriteTime: '2030-01-01' }];
    const sent = serve({
      [`GET ${base}/log/file`]: files,
      [`GET ${base}/log/file/update`]: [{ ...files[0], filename: 'update.txt' }],
      [`GET ${base}/log/file/app.txt`]: 'a line',
    });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/system/logs');
    await screen.findByRole('cell', { name: 'update.txt' });
    for (const [name, text] of [
      ['View app.txt', /a line/],
      ['View update.txt', /Something went wrong/],
    ] as const) {
      click(name);
      const dialog = within(screen.getByRole('dialog'));
      await dialog.findByText(text);
      fireEvent(screen.getByRole('dialog'), new Event('close'));
    }
    const buttons = () => screen.getAllByRole('button', { name: 'Delete log files' });
    fireEvent.click(buttons()[0]!);
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    fireEvent.click(buttons()[0]!);
    fireEvent.click(buttons()[1]!);
    await waitFor(() =>
      expect(sent.map(([, , body]) => body)).toEqual([
        { name: 'DeleteLogFiles' },
        { name: 'DeleteUpdateLogFiles' },
      ]),
    );
  });

  it('tells about the instance and its disks', async () => {
    const prowlarr = { ...sonarr, id: 'p', name: 'Prowlarr', type: 'prowlarr', apiVersion: 'v1' };
    serve(
      {
        [`GET ${base}/system/status`]: { appName: 'Sonarr', osName: 'linux' },
        [`GET ${base}/diskspace`]: [{ path: '/media', freeSpace: 1, totalSpace: 2 }],
      },
      [sonarr, prowlarr],
    );
    open('/system/status');
    const details = await screen.findAllByRole('button', { name: 'Details' });
    fireEvent.click(details[0]!);
    await screen.findByText(/\/media ·/);
    await screen.findByText(/Sonarr · linux/);
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    fireEvent.click(details[1]!);
    await screen.findByRole('dialog');
  });

  it('says when a list fails or there is no instance', async () => {
    serve({});
    open('/system/tasks');
    expect((await screen.findAllByRole('alert')).length).toBeGreaterThan(0);
    cleanup();
    serve({}, []);
    open('/system/tasks');
    await screen.findByText('No instance is configured.');
  });
});
