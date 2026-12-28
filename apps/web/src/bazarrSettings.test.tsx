import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { BazarrSettings, type Settings } from './BazarrSettings';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const item = (id: number, language: string) => ({
  id,
  language,
  hi: 'False',
  forced: 'False',
  audio_exclude: 'False',
});
const settings: Settings = {
  languages: [
    { code2: 'en', name: 'English', enabled: true },
    { code2: 'fr', name: 'French', enabled: true },
    { code2: 'de', name: 'German', enabled: false },
  ],
  profiles: [
    { profileId: 1, name: 'Main', cutoff: 1, items: [item(1, 'en'), item(2, 'xx')] },
    { profileId: 2, name: 'Grouped', cutoff: null, profileType: 'enhanced', items: [] },
  ],
  series: { enabled: true, profile: 1 },
  movies: { enabled: false, profile: null },
  enabledProviders: ['os', 'bare', 'unknown'],
  providers: [
    {
      key: 'os',
      name: 'OpenSubtitles',
      description: 'A provider',
      inputs: [
        { type: 'text', key: 'user_name' },
        { type: 'password', key: 'password', description: 'Secret' },
        { type: 'switch', key: 'vip', name: 'VIP' },
        { type: 'chips', key: 'codecs' },
        { type: 'select', key: 'level', options: [{ label: 'Low', value: 'l' }] },
      ],
    },
    { key: 'bare', inputs: [] },
    { key: 'free', inputs: [] },
    { key: 'other', inputs: [{ type: 'chips', key: 'list' }] },
  ],
  values: { os: { user_name: 'me', password: '********', vip: true, codecs: ['a', 'b'] } },
};

function serve(data: unknown) {
  const sent: Record<string, unknown>[] = [];
  const state = { refuse: false };
  stubBrowser('/');
  vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
    if (!init) return data ? answer(data) : answer({}, 500);
    sent.push(JSON.parse(init.body as string) as Record<string, unknown>);
    return state.refuse
      ? answer({ error: 'upstream_failed' }, 502)
      : Promise.resolve(new Response(null, { status: 204 }));
  });
  return { sent, state };
}

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const choose = (name: string, value: string) =>
  fireEvent.change(screen.getByRole('combobox', { name }), { target: { value } });
const dialog = () => within(screen.getByRole('dialog'));
const closed = () => waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

describe('Bazarr settings', () => {
  it('says when they cannot be read', async () => {
    serve(undefined);
    render(<BazarrSettings instance="b" />);
    await screen.findByRole('alert');
  });

  it('saves languages, defaults and providers, and tells a refusal', async () => {
    const { sent, state } = serve(settings);
    render(<BazarrSettings instance="b" />);
    await screen.findByText('Languages');
    click('Remove French');
    choose('Add a language', 'de');
    choose('Profile of new movies', '1');
    choose('Profile of new series', '');
    click('Remove unknown');
    choose('Add a provider', 'free');
    await waitFor(() => expect(sent).toHaveLength(6));
    expect(sent).toEqual([
      { languages: ['en'] },
      { languages: ['en', 'fr', 'de'] },
      { movies: { enabled: true, profile: 1 } },
      { series: { enabled: false, profile: null } },
      { enabledProviders: ['os', 'bare'] },
      { enabledProviders: ['os', 'bare', 'unknown', 'free'] },
    ]);
    state.refuse = true;
    click('Remove bare');
    await screen.findByRole('alert');
  });

  it('keeps the settings of a provider', async () => {
    const { sent, state } = serve(settings);
    render(<BazarrSettings instance="b" />);
    await screen.findByText('Providers');
    click('Edit OpenSubtitles');
    fireEvent.change(dialog().getByLabelText('User name'), { target: { value: 'you' } });
    state.refuse = true;
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await screen.findByRole('alert');
    state.refuse = false;
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await closed();
    expect(sent.at(-1)).toEqual({
      enabledProviders: ['os', 'bare', 'unknown'],
      values: {
        os: { user_name: 'you', password: '********', vip: true, codecs: ['a', 'b'], level: 'l' },
      },
    });
    choose('Add a provider', 'other');
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await closed();
    expect(sent.at(-1)).toEqual({
      enabledProviders: ['os', 'bare', 'unknown', 'other'],
      values: { other: { list: [] } },
    });
    click('Edit OpenSubtitles');
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await closed();
  });

  it('adds, changes and deletes profiles', async () => {
    const { sent } = serve(settings);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    render(<BazarrSettings instance="b" />);
    await screen.findByText('Language profiles');
    click('Delete Main');
    expect(sent).toEqual([]);
    confirm.mockReturnValue(true);
    click('Delete Main');
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({
      profiles: [{ profileId: 2 }],
      series: { enabled: false, profile: null },
    });

    click('Edit Main');
    const boxes = dialog().getAllByRole('checkbox', { name: 'Forced' });
    fireEvent.click(boxes[0]!);
    fireEvent.click(boxes[0]!);
    fireEvent.click(dialog().getAllByRole('checkbox', { name: 'Hearing impaired' })[1]!);
    fireEvent.click(dialog().getByRole('button', { name: 'Remove English' }));
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await closed();
    expect(sent[1]).toMatchObject({
      profiles: [{ cutoff: null, items: [{ language: 'xx', hi: 'True' }] }, { profileId: 2 }],
    });

    click('Add a profile');
    fireEvent.change(dialog().getByRole('textbox', { name: 'Name' }), {
      target: { value: 'New' },
    });
    fireEvent.change(dialog().getByRole('combobox', { name: 'Add a language' }), {
      target: { value: 'en' },
    });
    fireEvent.change(dialog().getByRole('combobox', { name: 'Add a language' }), {
      target: { value: 'fr' },
    });
    fireEvent.click(dialog().getByRole('button', { name: 'Save' }));
    await closed();
    expect((sent[2]!.profiles as unknown[])[2]).toMatchObject({
      profileId: 3,
      name: 'New',
      items: [
        { id: 1, language: 'en' },
        { id: 2, language: 'fr' },
      ],
    });
    click('Add a profile');
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await closed();
  });
});
