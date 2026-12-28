import { waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vite-plus/test';

it('mounts the application', async () => {
  vi.stubGlobal('fetch', () => Promise.reject(new Error('no server')));
  document.body.innerHTML = '<div id="root"></div>';
  await import('./main');
  await waitFor(() => expect(document.querySelector('h1')?.textContent).toBe('Unifiarr'));
});
