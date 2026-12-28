// How many downloads the instances hold, and whether one of them needs attention.
import { useCallback, useEffect, useState } from 'react';

import { request } from './api';
import { reconnected, useEvents } from './events';
import type { Health } from './useHealth';

interface Status {
  totalCount: number;
  errors: boolean;
  warnings: boolean;
}

export function useQueueStatus(instances: Health[] | undefined): Status {
  const [total, setTotal] = useState<Status>({ totalCount: 0, errors: false, warnings: false });
  const paths = (instances ?? [])
    .filter((instance) => instance.type !== 'prowlarr' && instance.apiVersion)
    .map((instance) => `instances/${instance.id}/api/${instance.apiVersion}/queue/status`)
    .join(' ');

  const refresh = useCallback(async () => {
    const answers = await Promise.all(
      paths
        .split(' ')
        .filter(Boolean)
        // An instance that does not answer is already named by the banner.
        .map((path) => request<Status>(path).catch(() => undefined)),
    );
    setTotal({
      totalCount: answers.reduce((sum, answer) => sum + (answer?.totalCount ?? 0), 0),
      errors: answers.some((answer) => answer?.errors),
      warnings: answers.some((answer) => answer?.warnings),
    });
  }, [paths]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEvents((name) => {
    if (name === 'queue' || name === 'queue/status' || name === reconnected) void refresh();
  });

  return total;
}
