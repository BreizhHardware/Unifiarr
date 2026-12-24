import { useCallback, useEffect, useState } from 'react';

import { ApiError, request } from './api';
import { reconnected, useEvents } from './events';

export interface Health {
  id: string;
  name: string;
  type: 'sonarr' | 'radarr' | 'prowlarr';
  reachable: boolean;
  error?: string;
  version?: string;
  apiVersion?: string;
  realtime: boolean;
  issues: { source: string; type: string; message: string }[];
}

// The health of the instances, refreshed when the server reports a change.
export function useHealth(onSignedOut: () => void) {
  const [instances, setInstances] = useState<Health[]>();
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const answer = await request<{ instances: Health[] }>('unified/health');
      setInstances(answer.instances);
      setFailed(false);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'unauthenticated') onSignedOut();
      else setFailed(true);
    }
  }, [onSignedOut]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEvents((name) => {
    if (name === 'unifiarr/connection' || name === 'health' || name === reconnected) void refresh();
  });

  return { instances, failed, refresh };
}
