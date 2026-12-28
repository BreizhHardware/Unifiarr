import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { choices, passes, type Condition, type Field, type Operator } from './customFilters';
import type { Copy, Title } from './library';
import { LibraryPage } from './LibraryPage';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.unstubAllGlobals();
});

const now = Date.parse('2026-06-01T00:00:00Z');
const copy: Copy = {
  instanceId: 'r',
  id: 1,
  apiVersion: 'v3',
  monitored: true,
  added: '2026-05-31T00:00:00Z',
  sizeOnDisk: 2 * 1024 ** 3,
  fileCount: 0,
  expectedCount: 1,
  tagNames: ['kids'],
  profile: 'HD',
};
const title: Title = {
  key: 'a',
  type: 'movie',
  title: 'Paper Comet',
  sortTitle: 'paper comet',
  year: 2018,
  overview: '',
  status: 'released',
  genres: ['Drama', 'Mystery'],
  copies: [copy],
};

const holds = (field: Field, operator: Operator, value: string) =>
  passes(title, copy, [{ field, operator, value }], now);

describe('filter conditions', () => {
  it('compares what the library holds', () => {
    const yes: [Field, Operator, string][] = [
      ['title', 'contains', 'COMET'],
      ['title', 'notContains', 'moon'],
      ['title', 'equal', 'paper comet'],
      ['title', 'notEqual', 'paper'],
      ['year', 'equal', '2018'],
      ['year', 'notEqual', '2019'],
      ['year', 'greaterThan', '2017'],
      ['year', 'greaterThanOrEqual', '2018'],
      ['year', 'lessThan', '2019'],
      ['year', 'lessThanOrEqual', '2018'],
      ['size', 'equal', '2'],
      ['added', 'inLast', '7'],
      ['added', 'notInLast', '0'],
      ['genre', 'equal', 'mystery'],
      ['genre', 'notEqual', 'comedy'],
      ['tag', 'equal', 'kids'],
      ['profile', 'equal', 'HD'],
      ['status', 'equal', 'released'],
      ['monitored', 'equal', 'true'],
      ['missing', 'equal', 'true'],
    ];
    for (const condition of yes)
      expect([condition, holds(...condition)]).toEqual([condition, true]);
    expect(holds('year', 'greaterThan', '2018')).toBe(false);
    expect(holds('added', 'inLast', '0')).toBe(false);
    expect(passes(title, { ...copy, profile: undefined }, [], now)).toBe(true);
    expect(choices([title], 'genre')).toEqual(['Drama', 'Mystery']);
    expect(choices([{ ...title, copies: [{ ...copy, profile: undefined }] }], 'profile')).toEqual(
      [],
    );
  });
});

describe('saved filters of the library', () => {
  it('are built, applied, changed and deleted', async () => {
    let held: { id: number; label: string; conditions: Condition[] }[] = [];
    const sent: string[] = [];
    stubBrowser('/library');
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      if (init) {
        sent.push(`${init.method} ${url}`);
        const body = init.body ? JSON.parse(init.body as string) : undefined;
        held = body ? [{ id: 1, ...body }] : [];
        return answer(held[0] ?? {});
      }
      if (url === '/api/filters') return answer(held);
      return answer({ titles: [title], unavailable: [] });
    });
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
    vi.stubGlobal('confirm', confirm);
    render(
      <MemoryRouter>
        <LibraryPage instances={[]} />
      </MemoryRouter>,
    );
    const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
    const pick = (name: string, value: string, index = 0) =>
      fireEvent.change(screen.getAllByLabelText(name)[index]!, { target: { value } });

    await screen.findByRole('listitem', { name: 'Paper Comet' });
    click('Custom filters');
    screen.getByText('No filter is saved.');
    click('New filter');
    click('Cancel');
    click('New filter');
    pick('Name', 'Old');
    pick('Value', 'comet');
    click('Add a condition');
    pick('Field', 'monitored', 1);
    pick('Value', 'false', 1);
    pick('Field', 'genre', 0);
    pick('Operator', 'notEqual', 0);
    pick('Value', 'Mystery', 0);
    click('Add a condition');
    pick('Field', 'year', 2);
    pick('Value', '2000', 2);
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[2]!);
    click('Save');
    // Saved, it is in use: nothing passes it.
    await screen.findByText('No title matches.');
    // And picked by hand.
    pick('Filter', '');
    await screen.findByRole('listitem', { name: 'Paper Comet' });
    pick('Filter', '1');
    fireEvent(document.querySelector('dialog')!, new Event('close'));
    click('Custom filters');

    click('Edit · Old');
    fireEvent.click(screen.getAllByRole('button', { name: 'Remove' })[0]!);
    pick('Value', 'true');
    click('Save');
    await screen.findByRole('listitem', { name: 'Paper Comet' });

    click('Delete · Old');
    click('Delete · Old');
    await screen.findByText('No filter is saved.');
    expect(sent).toEqual(['POST /api/filters', 'PUT /api/filters/1', 'DELETE /api/filters/1']);
    await waitFor(() =>
      expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Filter' }).value).toBe(''),
    );
  });
});
