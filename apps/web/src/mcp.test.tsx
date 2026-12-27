import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { McpSettings } from './McpSettings';
import { answer, stubBrowser } from './test/fakes';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('MCP server', () => {
  it('says when its state cannot be read', async () => {
    stubBrowser('/');
    vi.stubGlobal('fetch', () => answer({}, 500));
    render(<McpSettings />);
    await screen.findByRole('alert');
  });

  it('is turned on, given a new token and turned off', async () => {
    let enabled = false;
    let access = 'read';
    stubBrowser('/');
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) => {
      if (init?.method === 'PUT')
        access = (JSON.parse(init.body as string) as { access: string }).access;
      else if (init) enabled = init.method === 'POST';
      return answer(init ? { token: 'secret-token' } : { enabled, access });
    });
    const confirm = vi.fn(() => false);
    vi.stubGlobal('confirm', confirm);
    render(<McpSettings />);
    await screen.findByText('The server is off.');
    click('Turn on');
    await screen.findByDisplayValue('secret-token');
    await screen.findByText(/The server is on/);
    click('New token');
    click('Turn off');
    expect(confirm).toHaveBeenCalledTimes(2);
    const level = () => screen.getByRole<HTMLSelectElement>('combobox');
    const pick = (value: string) => fireEvent.change(level(), { target: { value } });
    pick('write');
    await waitFor(() => expect(level().value).toBe('write'));
    pick('delete');
    expect(access).toBe('write');
    confirm.mockReturnValue(true);
    pick('delete');
    await waitFor(() => expect(level().value).toBe('delete'));
    click('New token');
    await screen.findByDisplayValue('secret-token');
    click('Turn off');
    await screen.findByText('The server is off.');
    expect(screen.queryByDisplayValue('secret-token')).toBeNull();
  });
});
