import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const instance = {
  id: 'r',
  name: 'r',
  type: 'radarr',
  apiVersion: 'v3',
  reachable: true,
  realtime: true,
  issues: [],
};

const catalogue = {
  restorable: null as string | null,
  profiles: [
    { id: 'a', name: 'French', description: 'One<br>Two<b>!</b>', applied: false, outdated: false },
    { id: 'b', name: 'Done', description: '', applied: true, outdated: false },
    { id: 'c', name: 'Old', description: '', applied: true, outdated: true },
  ],
};

const format = (id: string, over: object) => ({
  id,
  name: id,
  action: 'create',
  managed: false,
  current: null,
  score: 100,
  guideScore: 100,
  ...over,
});

const preview = {
  profile: { name: 'French', action: 'update', managed: false },
  differences: [{ setting: 'cutoff', from: '', to: 'WEB' }],
  formats: [format('Mine', { action: 'update', current: 5, score: 7 }), format('New', {})],
  groups: [
    {
      name: 'Extras',
      description: 'More',
      formats: [{ id: 'x', name: 'Extra', selected: false }],
    },
  ],
  sizeKinds: ['movie'],
  sizes: [{ setting: 'SDTV', from: '1', to: '2' }],
  namingVariants: { movieFolderFormat: { default: '{Movie}' } },
  naming: [{ setting: 'movieFolderFormat', from: 'a', to: '{Movie}' }],
  conflicts: ['A + B'],
  options: { formats: [] as string[], scores: null, sizes: '', naming: null },
};

type Reply = [number, unknown];

function serve(routes: Record<string, Reply>) {
  const sent: [string, unknown][] = [];
  stubBrowser('/');
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    if (url === '/api/auth/session') return answer({ setupRequired: false, user: { name: 'a' } });
    if (url === '/api/unified/health') return answer({ instances: [instance] });
    const route = url.replace('/api/trash/r/', '');
    if (init) sent.push([route, JSON.parse(init.body as string)]);
    const [status, body] = routes[route] ?? [502, {}];
    return status === 204 ? Promise.resolve(new Response(null, { status })) : answer(body, status);
  });
  window.history.pushState({}, '', '/settings/trash');
  render(<App />);
  return sent;
}

const dialog = () => within(screen.getByRole('dialog'));
const open = async () => {
  fireEvent.click(await screen.findByRole('button', { name: 'Preview French' }));
  await screen.findByRole('dialog');
};

describe('TRaSH guides', () => {
  it('previews every choice before applying, and confirms what is overwritten', async () => {
    const routes: Record<string, Reply> = {
      profiles: [200, catalogue],
      'profiles/a/preview': [200, preview],
      'profiles/a/apply': [400, [{ errorMessage: 'Refused' }]],
    };
    const sent = serve(routes);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    await screen.findByText('✓ Applied');
    screen.getByText('↻ Update available');
    await open();
    const choices = () => sent.filter(([route]) => route.endsWith('preview')).length;
    const settled = () =>
      waitFor(() =>
        expect(
          (dialog().getByRole('button', { name: 'Apply' }) as HTMLButtonElement).disabled,
        ).toBe(false),
      );
    const last = () => (sent.at(-1)![1] as { options: object }).options;

    const score = () => dialog().getByRole('spinbutton', { name: 'Score of Mine' });
    fireEvent.blur(score());
    expect(choices()).toBe(1);
    for (const [typed, scores] of [
      ['9', { Mine: 9 }],
      ['', {}],
      ['100', {}],
    ] as const) {
      fireEvent.change(score(), { target: { value: typed } });
      fireEvent.blur(score());
      await settled();
      expect(last()).toMatchObject({ scores });
    }
    const extra = dialog().getByRole('checkbox', { name: 'Extra' });
    fireEvent.click(extra);
    await settled();
    expect(last()).toMatchObject({ formats: ['x'] });
    fireEvent.change(dialog().getByRole('combobox', { name: 'Quality definitions' }), {
      target: { value: 'movie' },
    });
    await settled();
    fireEvent.change(dialog().getByRole('combobox', { name: 'Movie folder format' }), {
      target: { value: 'default' },
    });
    await settled();
    expect(last()).toMatchObject({ naming: { movieFolderFormat: 'default' } });

    routes['profiles/a/preview'] = [502, {}];
    fireEvent.click(extra);
    await dialog().findByText(/The request failed/);
    await settled();

    const apply = () => fireEvent.click(dialog().getByRole('button', { name: 'Apply' }));
    apply();
    expect(confirm).toHaveBeenLastCalledWith(
      'Overwrite what Unifiarr did not create: French, Mine?',
    );
    confirm.mockReturnValue(true);
    apply();
    await dialog().findByText('Refused');
    expect(sent.at(-1)![1]).toMatchObject({ overwrite: ['French', 'Mine'] });
    routes['profiles/a/apply'] = [204, null];
    await settled();
    apply();
    await screen.findByText('✓ Saved.');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('applies what needs no confirmation and closes', async () => {
    const created = {
      ...preview,
      profile: { name: 'French', action: 'create', managed: false },
      differences: [],
      formats: [],
      groups: [],
      sizeKinds: null,
      sizes: [],
      namingVariants: null,
      naming: [],
      conflicts: [],
    };
    const sent = serve({
      profiles: [200, catalogue],
      'profiles/a/preview': [200, created],
      'profiles/a/apply': [204, null],
    });
    await open();
    fireEvent(screen.getByRole('dialog'), new Event('close'));
    await open();
    fireEvent.click(dialog().getByRole('button', { name: 'Apply' }));
    await screen.findByText('✓ Saved.');
    expect(sent.at(-1)![1]).toMatchObject({ overwrite: [] });
  });

  it('gives up a format that is unchecked', async () => {
    const chosen = {
      ...preview,
      groups: [{ ...preview.groups[0]!, formats: [{ id: 'x', name: 'Extra', selected: true }] }],
      options: { ...preview.options, formats: ['x', 'y'] },
    };
    const sent = serve({ profiles: [200, catalogue], 'profiles/a/preview': [200, chosen] });
    await open();
    fireEvent.click(dialog().getByRole('checkbox', { name: 'Extra' }));
    await waitFor(() => expect(sent.at(-1)![1]).toMatchObject({ options: { formats: ['y'] } }));
  });

  it('restores after a confirmation, and tells what fails', async () => {
    const routes: Record<string, Reply> = {
      profiles: [200, { ...catalogue, restorable: '2030-01-01T00:00:00Z' }],
      rollback: [400, [{ errorMessage: 'In use' }]],
    };
    const sent = serve(routes);
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    const restore = await screen.findByRole('button', { name: /^Restore/ });
    fireEvent.click(restore);
    expect(sent).toHaveLength(0);
    confirm.mockReturnValue(true);
    fireEvent.click(restore);
    await screen.findByText(/The request failed.*In use/);
    routes.rollback = [204, null];
    fireEvent.click(restore);
    await screen.findByText('✓ Restored.');
    fireEvent.click(screen.getByRole('button', { name: 'Preview French' }));
    await screen.findByText(/The request failed/);
  });

  it('says when the guides cannot be read', async () => {
    serve({});
    await screen.findByText('✗ The guides or the instance cannot be read.');
  });
});
