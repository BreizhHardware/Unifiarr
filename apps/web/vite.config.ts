import react from '@vitejs/plugin-react';
import istanbul from 'vite-plugin-istanbul';
import { defineConfig } from 'vite-plus';

// Instrumentation is for the end-to-end coverage build only, never for releases.
const coverage = process.env.UNIFIARR_COVERAGE === 'true';

export default defineConfig({
  plugins: [
    react(),
    ...(coverage
      ? [istanbul({ include: 'src/**', extension: ['.ts', '.tsx'], forceBuildInstrument: true })]
      : []),
  ],
  build: { sourcemap: coverage },
  server: {
    proxy: {
      '/api': { target: 'http://localhost:8080', ws: true },
      '/feed': { target: 'http://localhost:8080' },
      // Not the MCP settings page, under /settings/mcp.
      '^/mcp$': { target: 'http://localhost:8080' },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: ['src/**/*.test.{ts,tsx}', 'src/test/**'],
      reporter: ['text-summary', 'lcov', 'json-summary'],
    },
  },
});
