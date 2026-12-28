import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { exported, imported, type Condition } from './RuleList';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

type Reply = [status: number, body: unknown] | unknown;

const instance = (id: string, type: string, apiVersion = 'v3') => ({
  id,
  name: id,
  type,
  apiVersion,
  reachable: true,
  realtime: true,
  issues: [],
});

function serve(routes: Record<string, Reply>, instances: unknown[] = [instance('s', 'sonarr')]) {
  const sent: [string, string, unknown][] = [];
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
const dialogs = () => screen.getAllByRole('dialog');
const dialog = () => within(dialogs().at(-1)!);
const close = () => fireEvent(dialogs().at(-1)!, new Event('close'));
const change = (element: HTMLElement, value: string) =>
  fireEvent.change(element, { target: { value } });
const base = 's/api/v3';

const condition: Condition = {
  name: 'Words',
  implementation: 'Title',
  implementationName: 'Release Title',
  negate: false,
  required: true,
  fields: [{ name: 'value', label: 'Expression', type: 'textbox', value: 'x' }],
};

describe('lists', () => {
  const delays = [
    { id: 2, order: 2, enableUsenet: false, preferredProtocol: 'torrent', tags: [1] },
    { id: 1, order: 1, enableUsenet: true, preferredProtocol: 'usenet', tags: [] },
    { id: 3, order: 3, preferredProtocol: 'usenet', tags: [] },
  ];

  it('adds, orders, edits and deletes entries', async () => {
    const routes: Record<string, Reply> = {
      [`GET ${base}/delayprofile`]: delays,
      [`GET ${base}/tag`]: [{ id: 1, label: 'fav' }],
      [`PUT ${base}/delayprofile/2`]: [400, [{ errorMessage: 'No protocol' }]],
    };
    const sent = serve(routes);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/settings/delays');
    const up = await screen.findAllByRole('button', { name: /^Move .* up$/ });
    fireEvent.click(up[0]!);
    fireEvent.click(up[1]!);
    await waitFor(() =>
      expect(sent.map(([, route]) => route)).toEqual([
        `${base}/delayprofile/reorder/2`,
        `${base}/delayprofile/reorder/3?after=1`,
      ]),
    );

    fireEvent.click(screen.getAllByRole('button', { name: /^Edit/ })[1]!);
    await dialog().findByRole('option', { name: 'fav' });
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await dialog().findByText('No protocol');
    close();

    click('Add');
    change(dialog().getByRole('combobox', { name: 'Preferred protocol' }), 'torrent');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sent.at(-1)![0]).toBe('POST');
    expect(sent.at(-1)![2]).toMatchObject({
      preferredProtocol: 'torrent',
      tags: [],
      usenetDelay: 0,
    });

    const remove = screen.getAllByRole('button', { name: /^Delete/ })[0]!;
    const count = sent.length;
    fireEvent.click(remove);
    expect(sent).toHaveLength(count);
    confirm.mockReturnValue(true);
    fireEvent.click(remove);
    await waitFor(() => expect(sent.at(-1)![1]).toBe(`${base}/delayprofile/1`));
  });

  it('reads words separated by commas', async () => {
    const sent = serve({ [`GET ${base}/releaseprofile`]: [] });
    open('/settings/releases');
    await screen.findByText('Nothing is configured yet.');
    click('Add');
    change(dialog().getByRole('textbox', { name: 'Must contain' }), 'a, b,');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent[0]![2]).toMatchObject({ required: ['a', 'b'] }));
  });

  it('lists the exclusions of each application, and only those who have them', async () => {
    serve(
      {
        ['GET s/api/v3/importlistexclusion/paged?page=1&pageSize=1000']: {
          records: [{ id: 1, title: 'Show', tvdbId: 5 }],
        },
        ['GET r/api/v3/exclusions/paged?page=1&pageSize=1000']: { records: [{ id: 2 }] },
        ['GET n/api/v5/importlistexclusion?page=1&pageSize=1000']: { records: [] },
      },
      [
        instance('s', 'sonarr'),
        instance('r', 'radarr'),
        instance('n', 'sonarr', 'v5'),
        instance('p', 'prowlarr', 'v1'),
      ],
    );
    open('/settings/exclusions');
    await screen.findByText('Show');
    const picker = screen.getByRole('combobox', { name: 'Instance' });
    expect(within(picker).queryByRole('option', { name: 'p' })).toBeNull();
    change(picker, 'r');
    await screen.findByText('2');
    change(picker, 'n');
    await screen.findByText('Nothing is configured yet.');
    fireEvent.click(screen.getByRole('link', { name: 'Sync profiles' }));
    await screen.findByRole('region', { name: 'Sync profiles' });
    fireEvent.click(screen.getByRole('link', { name: 'Remote path mappings' }));
    await screen.findByRole('region', { name: 'Remote path mappings' });
    await screen.findByRole('alert');
  });
});

describe('release profiles of Sonarr v5', () => {
  it('sends what it requires', async () => {
    const sent = serve({ 'GET n/api/v5/releaseprofile': [] }, [instance('n', 'sonarr', 'v5')]);
    open('/settings/releases');
    await screen.findByText('Nothing is configured yet.');
    click('Add');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(sent[0]![2]).toMatchObject({ airDateGracePeriod: 0, excludedTags: [] }),
    );
  });
});

describe('rules', () => {
  const rule = { id: 4, name: 'Rule', tags: [1], specifications: [condition] };

  it('writes and reads shared JSON', () => {
    const text = exported({ ...rule, specifications: [condition] });
    expect(JSON.parse(text).specifications[0].fields).toEqual({ value: 'x' });
    expect(imported(text, [condition]).specifications[0]!.fields[0]!.value).toBe('x');
    const listed = JSON.stringify({
      ...rule,
      specifications: [{ ...condition, fields: [{ name: 'other', value: 1 }] }],
    });
    expect(imported(listed, [condition]).specifications[0]!.fields[0]!.value).toBe('x');
  });

  it('edits the conditions, imports, exports, clones and deletes', async () => {
    const routes: Record<string, Reply> = {
      [`GET ${base}/autotagging`]: [rule],
      [`GET ${base}/autotagging/schema`]: [condition],
      [`GET ${base}/tag`]: [{ id: 1, label: 'fav' }],
      [`PUT ${base}/autotagging/4`]: [400, [{ errorMessage: 'Taken' }]],
    };
    const sent = serve(routes);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/settings/autotagging');
    await screen.findByText('Rule');
    await new Promise((done) => setTimeout(done, 0));

    click('Edit Rule');
    await dialog().findByRole('option', { name: 'fav' });
    change(dialog().getByRole('textbox', { name: 'Name' }), 'Renamed');
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Remove tags automatically' }));
    fireEvent.change(dialog().getByRole('listbox', { name: 'Tags' }), { target: { value: '1' } });
    fireEvent.click(dialog().getByRole('button', { name: 'Edit Words' }));
    change(dialog().getByRole('textbox', { name: 'Expression' }), 'y');
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Negate' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Apply' }));
    change(dialog().getByRole('combobox', { name: 'Add condition' }), '0');
    close();
    change(dialog().getByRole('combobox', { name: 'Add condition' }), '0');
    change(dialog().getByRole('textbox', { name: 'Name' }), 'Second');
    fireEvent.click(dialog().getByRole('button', { name: 'Apply' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Remove Second' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await dialog().findByText('Taken');
    expect(sent[0]![2]).toMatchObject({
      name: 'Renamed',
      removeTagsAutomatically: true,
      specifications: [{ negate: true, fields: [{ value: 'y' }] }],
    });
    close();

    click('Clone Rule');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(sent.at(-1)![0]).toBe('POST');

    click('Export Rule');
    fireEvent.click(dialog().getByRole('button', { name: 'Import' }));
    await waitFor(() => expect(dialog().getByRole('button', { name: 'Save' })).toBeDefined());
    close();
    click('Import');
    fireEvent.click(dialog().getByRole('button', { name: 'Import' }));
    await screen.findByText(/The request failed/);
    close();

    click('Delete Rule');
    const count = sent.length;
    confirm.mockReturnValue(true);
    click('Delete Rule');
    await waitFor(() => expect(sent).toHaveLength(count + 1));
  });

  it('adds a custom format', async () => {
    const sent = serve({
      [`GET ${base}/customformat`]: [],
      [`GET ${base}/customformat/schema`]: [condition],
    });
    open('/settings/formats');
    await screen.findByText('Nothing is configured yet.');
    await new Promise((done) => setTimeout(done, 0));
    click('Add');
    change(dialog().getByRole('textbox', { name: 'Name' }), 'New');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent[0]?.slice(0, 2)).toEqual(['POST', `${base}/customformat`]));
  });
});

describe('qualities', () => {
  const profile = {
    id: 1,
    name: 'HD',
    upgradeAllowed: false,
    cutoff: 3,
    minFormatScore: 0,
    cutoffFormatScore: 0,
    minUpgradeFormatScore: 1,
    language: { id: 1, name: 'English' },
    items: [
      { quality: { id: 1, name: 'SD' }, allowed: false },
      { quality: { id: 3, name: 'HD-web' }, allowed: true },
      { id: 1000, name: 'Group', items: [], allowed: true },
    ],
    formatItems: [
      { format: 1, name: 'Good', score: 0 },
      { format: 2, name: 'Bad', score: 0 },
    ],
  };

  it('edits, orders and saves a profile', async () => {
    const sent = serve(
      {
        'GET r/api/v3/qualityprofile': [profile],
        'GET r/api/v3/qualityprofile/schema': { ...profile, formatItems: [] },
        'GET r/api/v3/language': [
          { id: 1, name: 'English' },
          { id: 2, name: 'French' },
        ],
        'PUT r/api/v3/qualityprofile/1': [400, [{ errorMessage: 'Cutoff' }]],
      },
      [instance('r', 'radarr')],
    );
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/settings/profiles');
    await screen.findByText('HD');

    click('Edit HD');
    await dialog().findByRole('option', { name: 'French' });
    change(dialog().getByRole('textbox', { name: 'Name' }), 'Best');
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Upgrades allowed' }));
    change(dialog().getByRole('combobox', { name: 'Upgrade until' }), '1000');
    change(dialog().getByRole('combobox', { name: 'Language' }), '2');
    change(dialog().getByRole('spinbutton', { name: 'Minimum custom format score' }), '5');
    change(dialog().getByRole('spinbutton', { name: 'Good' }), '50');
    fireEvent.click(dialog().getByRole('checkbox', { name: 'SD' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Move HD-web up' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await dialog().findByText('Cutoff');
    expect(sent[0]![2]).toMatchObject({
      name: 'Best',
      upgradeAllowed: true,
      cutoff: 1000,
      minFormatScore: 5,
      language: { id: 2 },
      items: [{ allowed: true }, { id: 1000 }, { quality: { id: 3 } }],
      formatItems: [{ score: 50 }, { score: 0 }],
    });
    close();

    for (const button of ['Add', 'Clone HD']) {
      click(button);
      if (button === 'Add') change(dialog().getByRole('textbox', { name: 'Name' }), 'New');
      fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(sent.at(-1)![0]).toBe('POST');
    }
    click('Delete HD');
    const count = sent.length;
    confirm.mockReturnValue(true);
    click('Delete HD');
    await waitFor(() => expect(sent).toHaveLength(count + 1));
  });

  it('saves the sizes and titles, and resets them after a confirmation', async () => {
    const definitions = [{ id: 1, title: 'SD', quality: { name: 'SDTV' }, minSize: 2 }];
    const sent = serve(
      {
        [`GET ${base}/qualitydefinition`]: definitions,
        ['GET n/api/v5/qualitydefinition']: definitions,
      },
      [instance('s', 'sonarr'), instance('n', 'sonarr', 'v5')],
    );
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/settings/qualities');
    const max = await screen.findByRole('spinbutton', { name: 'SDTV Maximum size' });
    change(max, '90');
    click('Save');
    await waitFor(() =>
      expect(sent[0]).toEqual([
        'PUT',
        `${base}/qualitydefinition/update`,
        [{ ...definitions[0], maxSize: 90 }],
      ]),
    );
    click('Reset');
    confirm.mockReturnValue(true);
    click('Reset');
    await waitFor(() => expect(sent[1]![2]).toEqual({ name: 'ResetQualityDefinitions' }));
    change(screen.getByRole('combobox', { name: 'Instance' }), 'n');
    await screen.findByRole('textbox', { name: 'SDTV Name' });
    expect(screen.queryByRole('spinbutton')).toBeNull();
    click('Save');
    await waitFor(() => expect(sent[2]![1]).toBe('n/api/v5/qualitydefinition'));
  });
});

describe('metadata', () => {
  it('only edits what ships with the application', async () => {
    serve({
      [`GET ${base}/metadata`]: [{ id: 1, name: 'Kodi', enable: false, fields: [] }],
    });
    open('/settings/metadata');
    await screen.findByRole('cell', { name: 'Kodi' });
    expect(screen.queryByRole('button', { name: 'Add' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete Kodi' })).toBeNull();
  });
});

describe('selections', () => {
  it('changes and deletes several formats at once', async () => {
    const rules = [1, 2].map((id) => ({ id, name: `F${id}`, specifications: [condition] }));
    const sent = serve({ [`GET ${base}/customformat`]: rules });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/settings/formats');
    const select = async (name: string) =>
      fireEvent.click(await screen.findByRole('checkbox', { name: `Select ${name}` }));
    await select('F1');
    await select('F2');
    await select('F2');
    click('Include when renaming');
    await waitFor(() =>
      expect(sent[0]).toEqual([
        'PUT',
        `${base}/customformat/bulk`,
        { ids: [1], includeCustomFormatWhenRenaming: true },
      ]),
    );
    await select('F1');
    click('Leave out when renaming');
    await waitFor(() => expect(sent).toHaveLength(2));
    await select('F1');
    click('Delete selected');
    confirm.mockReturnValue(true);
    click('Delete selected');
    await waitFor(() =>
      expect(sent[2]).toEqual(['DELETE', `${base}/customformat/bulk`, { ids: [1] }]),
    );
  });

  it('deletes several exclusions, clones entries and conditions', async () => {
    const sent = serve({
      [`GET ${base}/importlistexclusion/paged?page=1&pageSize=1000`]: {
        records: [1, 2].map((id) => ({ id, title: `T${id}`, tvdbId: id })),
      },
      [`GET ${base}/remotepathmapping`]: [{ id: 7, host: 'h' }],
      [`GET ${base}/customformat`]: [{ id: 1, name: 'F', specifications: [condition] }],
      [`GET ${base}/customformat/schema`]: [condition],
    });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    open('/settings/exclusions');
    const select = async (name: string) =>
      fireEvent.click(await screen.findByRole('checkbox', { name: `Select ${name}` }));
    await select('T1');
    await select('T2');
    await select('T2');
    click('Delete selected');
    confirm.mockReturnValue(true);
    click('Delete selected');
    await waitFor(() =>
      expect(sent[0]).toEqual(['DELETE', `${base}/importlistexclusion/bulk`, { ids: [1] }]),
    );

    fireEvent.click(screen.getByRole('link', { name: 'Remote path mappings' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Clone h' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(sent[1]![0]).toBe('POST'));

    fireEvent.click(screen.getByRole('link', { name: 'Custom formats' }));
    await screen.findByText('F');
    await new Promise((done) => setTimeout(done, 0));
    click('Edit F');
    fireEvent.click(dialog().getByRole('button', { name: 'Clone Words' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Apply' }));
    expect(dialog().getAllByRole('button', { name: /^Edit/ })).toHaveLength(2);
  });
});

describe('the rest of the settings', () => {
  it('offers the languages of the application for the interface', async () => {
    serve(
      {
        'GET s/api/v3/config/ui': { id: 1, uiLanguage: 1 },
        'GET s/api/v3/language': [
          { id: -1, name: 'Any' },
          { id: 1, name: 'English' },
        ],
        'GET p/api/v1/config/ui': { id: 1, uiLanguage: 'fr' },
        'GET p/api/v1/localization/options': [{ name: 'French', value: 'fr' }],
      },
      [instance('s', 'sonarr'), instance('p', 'prowlarr', 'v1')],
    );
    open('/settings/interface');
    // The header has its own "English": wait for the one of the instance.
    const instanceChoice = await screen.findByRole('combobox', { name: 'Instance' });
    await within(screen.getByRole('main')).findByRole('option', { name: 'English' });
    expect(screen.queryByRole('option', { name: 'Any' })).toBeNull();
    change(instanceChoice, 'p');
    await screen.findByRole('option', { name: 'French' });
  });

  it('flags the indexers Prowlarr synced', async () => {
    serve({ [`GET ${base}/indexer`]: [{ id: 1, name: 'Feed (Prowlarr)', fields: [] }] });
    open('/settings/indexers');
    await screen.findByText(/synced by Prowlarr/);
  });

  it('tests everything again from the warnings', async () => {
    const sent = serve({}, [
      {
        ...instance('s', 'sonarr'),
        issues: ['IndexerStatusCheck', 'DownloadClientStatusCheck'].map((source) => ({
          source,
          type: 'warning',
          message: source,
        })),
      },
    ]);
    open('/system/status');
    fireEvent.click(await screen.findByRole('button', { name: /Details/ }));
    click('Test all indexers');
    click('Test all download clients');
    await waitFor(() =>
      expect(sent.map(([, route]) => route)).toEqual([
        `${base}/indexer/testall`,
        `${base}/downloadclient/testall`,
      ]),
    );
  });
});
