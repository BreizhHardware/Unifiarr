import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { WebSocketServer } from 'ws';

const separator = '\u001e';

// A minimal SignalR hub: it accepts the handshake and sends one message.
export async function startFakeHub(apiKey: string) {
  const server = createServer((request, response) => {
    if (request.headers['x-api-key'] !== apiKey) {
      response.writeHead(401).end();
      return;
    }
    response.end(JSON.stringify({ connectionToken: 'token' }));
  });
  const sockets = new WebSocketServer({ server });
  sockets.on('connection', (socket) => {
    socket.once('message', () => {
      socket.send(`{}${separator}`);
      socket.send(
        `{"type":1,"target":"receiveMessage","arguments":[{"name":"queue"}]}${separator}`,
      );
    });
  });
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));

  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: () => {
      for (const socket of sockets.clients) socket.terminate();
      return new Promise((done) => server.close(done));
    },
  };
}
