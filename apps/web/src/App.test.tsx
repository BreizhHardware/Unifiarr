import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';

import { App } from './App';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('App', () => {
  it.each([
    ['online', () => Promise.resolve({ ok: true }), '✓ Server online'],
    ['failing', () => Promise.resolve({ ok: false }), '✗ Server unreachable'],
    ['unreachable', () => Promise.reject(new Error('down')), '✗ Server unreachable'],
  ])('reports a %s server', async (_name, fetchStub, expected) => {
    vi.stubGlobal('fetch', fetchStub);
    render(<App />);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe(expected));
  });
});
