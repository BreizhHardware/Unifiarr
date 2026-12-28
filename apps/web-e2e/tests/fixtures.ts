import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';

import { test as base } from '@playwright/test';

// Saves the Istanbul counters of each page before it closes.
export const test = base.extend({
  page: async ({ page }, use) => {
    await use(page);
    const coverage = await page.evaluate(
      () => (globalThis as { __coverage__?: unknown }).__coverage__,
    );
    if (coverage) {
      await mkdir('coverage/istanbul', { recursive: true });
      await writeFile(`coverage/istanbul/${randomUUID()}.json`, JSON.stringify(coverage));
    }
  },
});

export { expect } from '@playwright/test';
