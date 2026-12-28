import { useEffect, useRef } from 'react';

const retryDelay = 5000;

// Given to the listeners after a lost connection: messages may have been missed.
export const reconnected = 'unifiarr/reconnect';

type Listener = (name: string) => void;

// One connection serves every component that listens.
const listeners = new Set<Listener>();
let socket: WebSocket | undefined;
let timer: number | undefined;

const tell = (name: string) => listeners.forEach((listener) => listener(name));

function connect() {
  const { protocol, host } = window.location;
  const current = new WebSocket(`${protocol.replace('http', 'ws')}//${host}/api/events`);
  socket = current;
  current.onmessage = (event: MessageEvent<string>) => {
    tell((JSON.parse(event.data) as { name: string }).name);
  };
  current.onclose = () => {
    // A connection closed on purpose has been forgotten first.
    if (socket !== current) return;
    timer = window.setTimeout(() => {
      tell(reconnected);
      connect();
    }, retryDelay);
  };
}

function disconnect() {
  const current = socket;
  socket = undefined;
  window.clearTimeout(timer);
  current?.close();
}

// Calls the listener with the name of every real-time message.
export function useEvents(listener: Listener) {
  const latest = useRef(listener);
  useEffect(() => {
    latest.current = listener;
  });

  useEffect(() => {
    const listen = (name: string) => latest.current(name);
    listeners.add(listen);
    if (!socket) connect();
    return () => {
      listeners.delete(listen);
      if (listeners.size === 0) disconnect();
    };
  }, []);
}
