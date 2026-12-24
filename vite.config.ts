import { defineConfig } from 'vite-plus';

// Shared Oxlint and Oxfmt settings for the whole workspace.
const ignored = [
  '**/dist/**',
  '**/coverage/**',
  '**/.nx/**',
  '**/test-results/**',
  'pnpm-lock.yaml',
  'CHANGELOG.md',
  // Generated from the upstream OpenAPI files.
  'libs/api-types/src/**',
];

export default defineConfig({
  lint: { ignorePatterns: ignored, plugins: ['typescript', 'react', 'unicorn'] },
  fmt: { ignorePatterns: [...ignored, 'LICENSE'], singleQuote: true, printWidth: 100 },
});
