import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

import { ApiError, request } from './api';
import { reconnected, useEvents } from './events';

// Called when the server no longer accepts the session.
export const SignedOut = createContext<() => void>(() => {});

// Several messages often arrive together: they cause one reload.
const reloadDelay = 500;

// Reads from the server, and again when one of the named messages arrives.
export function useApi<T>(path: string, reloadOn: string[] = []) {
  const onSignedOut = useContext(SignedOut);
  const [data, setData] = useState<T>();
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);
  const timer = useRef<number>(undefined);

  const reload = useCallback(async () => {
    const current = ++latest.current;
    try {
      const answer = await request<T>(path);
      // An older request must not overwrite a newer one.
      if (current !== latest.current) return;
      setData(() => answer);
      setFailed(false);
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === 'unauthenticated') onSignedOut();
      else if (current === latest.current) setFailed(true);
    }
  }, [path, onSignedOut]);

  useEffect(() => {
    void reload();
    return () => window.clearTimeout(timer.current);
  }, [reload]);

  useEvents((name) => {
    if (name === reconnected || name === 'unifiarr/connection' || reloadOn.includes(name)) {
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void reload(), reloadDelay);
    }
  });

  return { data, failed, reload };
}
