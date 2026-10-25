import { WebSocketServer } from 'ws';

export function createHub({
  server, path = '/ws', getSnapshot, onHeartbeat = () => {}, onCatalog = () => {}, isRenderer = () => false, canRead = () => true, log = { warn() {} },
}) {
  const wss = new WebSocketServer({ server, path, maxPayload: 2 * 1024 * 1024 });
  // Il WebSocketServer ripete gli errori del server HTTP (es. porta occupata): senza listener il processo cadrebbe.
  wss.on('error', (err) => log.warn(`WebSocket: ${err.message}`));
  const renderers = new Set();

  wss.on('connection', (ws, req) => {
    // Senza listener un frame malformato farebbe cadere il processo.
    ws.on('error', (err) => log.warn(`Client WebSocket: ${err.message}`));
    // Solo il renderer locale manda heartbeat e riceve comandi: gli altri client leggono e basta.
    let renderer = false;
    try {
      renderer = isRenderer(req) === true;
    } catch (err) {
      log.warn(`Riconoscimento del renderer non riuscito: ${err.message}`);
    }
    // Gli altri client leggono soltanto, e solo se ammessi (da questo computer o con la sessione del pannello).
    if (!renderer) {
      let allowed = false;
      try {
        allowed = canRead(req) === true;
      } catch (err) {
        log.warn(`Controllo dell'accesso non riuscito: ${err.message}`);
      }
      if (!allowed) {
        ws.close(1008, 'accesso richiesto');
        return;
      }
    }
    if (renderer) {
      renderers.add(ws);
      ws.on('close', () => renderers.delete(ws));
    }
    try {
      ws.send(JSON.stringify({ type: 'snapshot', ...getSnapshot() }));
    } catch (err) {
      log.warn(`Snapshot non inviato: ${err.message}`);
      ws.close(1011, 'errore interno');
      return;
    }
    ws.on('message', (buf) => {
      if (!renderer) return;
      let msg;
      try { msg = JSON.parse(buf); } catch { return; }
      try {
        if (msg?.type === 'heartbeat') onHeartbeat(msg);
        else if (msg?.type === 'catalog') onCatalog(msg.scenes);
      } catch (err) {
        log.warn(`Messaggio del renderer non gestito: ${err.message}`);
      }
    });
  });

  function sendTo(clients, msg) {
    const text = JSON.stringify(msg);
    for (const client of clients) if (client.readyState === client.OPEN) client.send(text);
  }

  return {
    broadcast: (msg) => sendTo(wss.clients, msg),
    command: (msg) => sendTo(renderers, msg),
    clients: () => wss.clients.size,
    renderers: () => renderers.size,
    close() {
      for (const client of wss.clients) client.terminate();
      return new Promise((resolve) => wss.close(resolve));
    },
  };
}
