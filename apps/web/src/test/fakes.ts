// What the unit tests replace: the server and the browser features jsdom lacks.
import { vi } from 'vite-plus/test';

export class FakeSocket {
  static last: FakeSocket;
  static all: FakeSocket[] = [];
  onmessage?: (event: { data: string }) => void;
  onclose?: () => void;
  constructor(readonly url: string) {
    FakeSocket.last = this;
    FakeSocket.all.push(this);
  }
  close() {
    FakeSocket.all = FakeSocket.all.filter((socket) => socket !== this);
    this.onclose?.();
  }
  // Sends a message to every open connection of the application.
  static send(name: string) {
    for (const socket of FakeSocket.all) socket.onmessage?.({ data: JSON.stringify({ name }) });
  }
}

export function stubBrowser(path: string) {
  FakeSocket.all = [];
  vi.stubGlobal('WebSocket', FakeSocket);
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.history.replaceState(null, '', path);
}

export function answer(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(body === undefined ? null : JSON.stringify(body), { status }),
  );
}

export type Routes = Record<string, () => Promise<Response>>;

// Answers by path; a route can be changed during a test.
export function serve(routes: Routes) {
  const fetch = vi.fn((path: string, _init?: RequestInit) => routes[path.slice('/api/'.length)]!());
  vi.stubGlobal('fetch', fetch);
  return fetch;
}
