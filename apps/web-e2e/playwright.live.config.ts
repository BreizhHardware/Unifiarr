// End-to-end tests against the disposable instances: see .devcontainer/test-instances.sh.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineConfig, devices } from '@playwright/test';

const port = 8767;

export default defineConfig({
  testDir: 'live',
  forbidOnly: Boolean(process.env.CI),
  // The journey is one sequence on shared instances.
  workers: 1,
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: '../server/dist/unifiarr',
    url: `http://127.0.0.1:${port}/api/health`,
    env: {
      UNIFIARR_ADDR: `127.0.0.1:${port}`,
      UNIFIARR_CONFIG: 'live/config.yaml',
      UNIFIARR_DATA_DIR: mkdtempSync(join(tmpdir(), 'unifiarr-live-')),
      UNIFIARR_SETUP_CODE: 'live-setup-code-0123',
      SEED_API_KEY: process.env.SEED_API_KEY ?? '',
    },
    reuseExistingServer: false,
  },
});
