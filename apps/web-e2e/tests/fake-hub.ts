import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

import { WebSocketServer } from 'ws';

const separator = '\u001e';

// A minimal instance: its REST answers, and a SignalR hub that sends one message.
export async function startFakeHub(apiKey: string) {
  const server = createServer((request, response) => {
    if (request.headers['x-api-key'] !== apiKey) {
      response.writeHead(401).end();
      return;
    }
    const path = request.url?.split('?')[0] ?? '';
    const answers: Record<string, object> = {
      '/api': { current: 'v3' },
      '/api/v3/system/status': { version: '4.0.0' },
      '/api/v3/health': [{ source: 'Check', type: 'warning', message: 'Disk almost full' }],
      '/api/v3/config/host': { apiKey, port: 8989 },
    };
    response.setHeader('Content-Type', 'application/json');
    response.end(JSON.stringify(answers[path] ?? { connectionToken: 'token' }));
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
    // Sends a message to every connected client.
    send: (name: string, body: object) => {
      for (const socket of sockets.clients) {
        const message = { type: 1, target: 'receiveMessage', arguments: [{ name, body }] };
        socket.send(JSON.stringify(message) + separator);
      }
    },
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    stop: () => {
      for (const socket of sockets.clients) socket.terminate();
      return new Promise((done) => server.close(done));
    },
  };
}
