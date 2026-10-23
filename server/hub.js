import { WebSocketServer } from 'ws';

export function createHub({ server, path = '/ws', getSnapshot, onHeartbeat = () => {}, log = { warn() {} } }) {
  const wss = new WebSocketServer({ server, path, maxPayload: 2 * 1024 * 1024 });

  wss.on('connection', (ws) => {
    // Senza listener un frame malformato farebbe cadere il processo.
    ws.on('error', (err) => log.warn(`Client WebSocket: ${err.message}`));
    try {
      ws.send(JSON.stringify({ type: 'snapshot', ...getSnapshot() }));
    } catch (err) {
      log.warn(`Snapshot non inviato: ${err.message}`);
      ws.close(1011, 'errore interno');
      return;
    }
    ws.on('message', (buf) => {
      let msg;
      try { msg = JSON.parse(buf); } catch { return; }
      if (msg?.type !== 'heartbeat') return;
      try { onHeartbeat(msg); } catch (err) { log.warn(`Heartbeat non gestito: ${err.message}`); }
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
