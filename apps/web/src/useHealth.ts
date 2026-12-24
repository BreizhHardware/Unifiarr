import { useCallback, useEffect, useState } from 'react';

import { ApiError, request } from './api';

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

const retryDelay = 5000;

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
    let socket: WebSocket;
    let timer: number | undefined;
    let stopped = false;
    const connect = () => {
      const { protocol, host } = window.location;
      socket = new WebSocket(`${protocol.replace('http', 'ws')}//${host}/api/events`);
      socket.onmessage = (event: MessageEvent<string>) => {
        const { name } = JSON.parse(event.data) as { name: string };
        if (name === 'unifiarr/connection' || name === 'health') void refresh();
      };
      socket.onclose = () => {
        if (stopped) return;
        timer = window.setTimeout(() => {
          // Messages may have been missed, or the session closed.
          void refresh();
          connect();
        }, retryDelay);
      };
    };
    void refresh();
    connect();
    return () => {
      stopped = true;
      window.clearTimeout(timer);
      socket.close();
    };
  }, [refresh]);

  return { instances, failed, refresh };
}
