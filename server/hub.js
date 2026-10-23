import { WebSocketServer } from 'ws';

export function createHub({ server, path = '/ws', getSnapshot, onHeartbeat = () => {} }) {
  const wss = new WebSocketServer({ server, path });

  wss.on('connection', (ws) => {
    ws.send(JSON.stringify({ type: 'snapshot', ...getSnapshot() }));
    ws.on('message', (buf) => {
      let msg;
      try { msg = JSON.parse(buf); } catch { return; }
      if (msg.type === 'heartbeat') onHeartbeat(msg);
    });
  });

  return {
    broadcast(msg) {
      const text = JSON.stringify(msg);
      for (const client of wss.clients) if (client.readyState === client.OPEN) client.send(text);
    },
    clients: () => wss.clients.size,
    close() {
      for (const client of wss.clients) client.terminate();
      return new Promise((resolve) => wss.close(resolve));
    },
  };
}
