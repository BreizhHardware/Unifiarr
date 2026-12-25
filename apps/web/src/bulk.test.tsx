import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

const instance = (id: string, type: string, apiVersion?: string) => ({
  id,
  name: id,
  type,
  reachable: apiVersion !== undefined,
  apiVersion,
  realtime: true,
  issues: [],
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

type Sent = [method: string, path: string, body: unknown];

function open(instances: object[], reads: Record<string, unknown>) {
  stubBrowser('/library/edit');
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const route = url.slice('/api/'.length);
    if (init) {
      sent.push([init.method!, route, JSON.parse(init.body as string)]);
      return answer({});
    }
    if (route === 'auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (route === 'unified/health') return answer({ instances });
    return route in reads ? answer(reads[route]) : answer({ error: 'upstream_failed' }, 502);
  });
  render(<App />);
  return sent;
}

const click = async (name: string) => fireEvent.click(await screen.findByRole('button', { name }));
const choose = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
const check = (name: string) => fireEvent.click(screen.getByRole('checkbox', { name }));

const reads = (base: string, resource: string, tags: object[]) => ({
  [`${base}/${resource}`]: [
    { id: 2, title: 'Beta', sortTitle: 'beta', year: 2001, monitored: false, qualityProfileId: 1 },
    { id: 1, title: 'Alpha', sortTitle: 'alpha', year: 2000, monitored: true },
  ],
  [`${base}/qualityprofile`]: [{ id: 1, name: 'SD' }],
  [`${base}/rootfolder`]: [{ id: 1, path: '/new' }],
  [`${base}/tag`]: tags,
});

describe('editing several titles', () => {
  it('edits, monitors, updates, renames and deletes series', async () => {
    const base = 'instances/tv/api/v5';
    const sent = open(
      [instance('tv', 'sonarr', 'v5')],
      reads(base, 'series', [{ id: 5, label: 'kids' }]),
    );
    await click('Update all');
    await screen.findByText('✓ Request sent.');
    check('Alpha');
    check('Alpha');
    await click('Select all');
    await click('Select none');
    check('Beta');
    expect(screen.getByText('1 selected')).toBeTruthy();

    await click('Change selected (1)');
    await waitFor(() =>
      expect(sent[1]).toEqual(['PUT', `${base}/series/editor`, { seriesIds: [2] }]),
    );
    choose('Monitoring', 'true');
    choose('Quality profile', '1');
    choose('Series type', 'daily');
    choose('Season folders', 'false');
    choose('Move to root folder', '/new');
    check('Move the files');
    choose('Tag change', 'replace');
    await click('Change selected (1)');
    await waitFor(() =>
      expect(sent[2]![2]).toEqual({
        seriesIds: [2],
        monitored: true,
        qualityProfileId: 1,
        seriesType: 'daily',
        seasonFolder: false,
        rootFolderPath: '/new',
        moveFiles: true,
        tags: [],
        applyTags: 'replace',
      }),
    );

    choose('Season monitoring', 'none');
    await click('Apply');
    await click('Update selected');
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await click('Rename the files of the selected');
    await click('Delete selected');
    await waitFor(() => expect(sent).toHaveLength(5));
    confirm.mockReturnValue(true);
    await click('Rename the files of the selected');
    await click('Delete selected');
    await waitFor(() => expect(sent).toHaveLength(7));
    expect(sent.slice(3).map((request) => request[2])).toEqual([
      { series: [{ id: 2 }], monitoringOptions: { monitor: 'none' } },
      { name: 'RefreshSeries', seriesIds: [2] },
      { name: 'RenameSeries', seriesIds: [2] },
      { seriesIds: [2], deleteFiles: false, addImportListExclusion: false },
    ]);
  });

  it('deletes movies with their files, and follows the chosen instance', async () => {
    const base = 'instances/hd/api/v3';
    const sent = open(
      [instance('hd', 'radarr', 'v3'), instance('down', 'radarr')],
      reads(base, 'movie', []),
    );
    await screen.findByRole('checkbox', { name: 'Beta' });
    expect(screen.queryByRole('form', { name: 'Season monitoring' })).toBeNull();
    check('Beta');
    choose('Minimum availability', 'released');
    await click('Change selected (1)');
    await waitFor(() =>
      expect(sent[0]![2]).toEqual({ movieIds: [2], minimumAvailability: 'released' }),
    );
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    // Both the form to delete and the dialog of the browser are passed.
    fireEvent.click(screen.getAllByRole('checkbox', { name: 'Delete files' })[0]!);
    check('Add to the import exclusions');
    await click('Delete selected');
    await waitFor(() =>
      expect(sent[1]).toEqual([
        'DELETE',
        `${base}/movie/editor`,
        { movieIds: [2], deleteFiles: true, addImportExclusion: true },
      ]),
    );
    choose('Instance', 'down');
    const alerts = await screen.findAllByRole('alert');
    expect(alerts.map((alert) => alert.textContent).join()).toContain('✗');
  });

  it('says when the titles cannot be read', async () => {
    open([instance('hd', 'radarr', 'v3')], {});
    expect((await screen.findByRole('alert')).textContent).toContain('✗');
  });
});
