import { defineConfig } from 'vite-plus';

// Shared Oxlint and Oxfmt settings for the whole workspace.
const ignored = [
  '**/dist/**',
  '**/coverage/**',
  '**/.nx/**',
  '**/test-results/**',
  'pnpm-lock.yaml',
  'CHANGELOG.md',
];

export default defineConfig({
  lint: { ignorePatterns: ignored, plugins: ['typescript', 'react', 'unicorn'] },
  fmt: { ignorePatterns: [...ignored, 'LICENSE'], singleQuote: true, printWidth: 100 },
});
