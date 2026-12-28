// What changes something on an instance, and tells whether it worked.
import { useState } from 'react';

import { request } from './api';
import { translate } from './i18n';

export function useActions() {
  const [outcome, setOutcome] = useState<'done' | 'failed'>();

  async function run(action: () => Promise<unknown>) {
    setOutcome(undefined);
    try {
      await action();
      setOutcome('done');
    } catch {
      setOutcome('failed');
    }
  }

  // Not a status role: the header holds the only one.
  const message = (
    <p aria-live="polite">
      {outcome && translate(outcome === 'done' ? 'actionDone' : 'actionFailed')}
    </p>
  );
  return { run, message };
}

// Asks an instance to run one of its background commands.
export function command(base: string, name: string, values: object = {}) {
  return request(`${base}/command`, { name, ...values });
}

// Changes a resource as the applications expect it: read it, then write it whole.
export async function update<T extends object>(path: string, change: (current: T) => T) {
  const current = await request<T>(path);
  await request(path, change(current), 'PUT');
}
