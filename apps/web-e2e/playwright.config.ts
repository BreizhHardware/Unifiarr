import { defineConfig, devices } from '@playwright/test';

const port = 8765;

export default defineConfig({
  testDir: 'tests',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: `http://127.0.0.1:${port}`, trace: 'on-first-retry' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: '../server/dist/unifiarr-e2e',
    url: `http://127.0.0.1:${port}/api/health`,
    env: { UNIFIARR_ADDR: `127.0.0.1:${port}`, GOCOVERDIR: 'coverage/go' },
    // A clean stop is required for Go to flush its coverage data.
    gracefulShutdown: { signal: 'SIGTERM', timeout: 10_000 },
    reuseExistingServer: false,
  },
});
