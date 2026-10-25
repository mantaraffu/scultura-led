import { WebSocketServer } from 'ws';

export function createHub({
  server, path = '/ws', getSnapshot, onHeartbeat = () => {}, onCatalog = () => {},
  isRenderer = () => false, isPanel = () => null, canRead = () => true,
  panelHello = () => ({}), onPanelClose = () => {}, log = { warn() {} },
}) {
  const wss = new WebSocketServer({ server, path, maxPayload: 2 * 1024 * 1024 });
  // Il WebSocketServer ripete gli errori del server HTTP (es. porta occupata): senza listener il processo cadrebbe.
  wss.on('error', (err) => log.warn(`WebSocket: ${err.message}`));
  const renderers = new Set();
  const panels = new Map(); // WebSocket del pannello → chiave della sessione

  function ask(fn, req, what) {
    try {
      return fn(req);
    } catch (err) {
      log.warn(`${what} non riuscito: ${err.message}`);
      return null;
    }
  }

  // Chi è il client: il renderer di questo computer, il pannello con la sessione, un lettore ammesso; gli altri no.
  function classify(req) {
    if (ask(isRenderer, req, 'Riconoscimento del renderer') === true) return { role: 'renderer' };
    const key = ask(isPanel, req, 'Riconoscimento del pannello');
    if (typeof key === 'string') return { role: 'panel', key };
    // Chi chiede il pannello senza esserlo non diventa un lettore.
    if (new URL(req.url ?? '/', 'http://localhost').searchParams.get('role') === 'panel') return null;
    if (ask(canRead, req, 'Controllo dell\'accesso') === true) return { role: 'reader' };
    return null;
  }

  wss.on('connection', (ws, req) => {
    // Senza listener un frame malformato farebbe cadere il processo.
    ws.on('error', (err) => log.warn(`Client WebSocket: ${err.message}`));
    const who = classify(req);
    if (!who) {
      ws.close(1008, 'accesso richiesto');
      return;
    }
    if (who.role === 'renderer') {
      renderers.add(ws);
      ws.on('close', () => renderers.delete(ws));
    } else if (who.role === 'panel') {
      panels.set(ws, who.key);
      ws.on('close', () => {
        panels.delete(ws);
        try {
          onPanelClose(who.key);
        } catch (err) {
          log.warn(`Chiusura del pannello non gestita: ${err.message}`);
        }
      });
    }
    try {
      const hello = who.role === 'panel' ? panelHello() : { type: 'snapshot', ...getSnapshot() };
      ws.send(JSON.stringify(hello));
    } catch (err) {
      log.warn(`Snapshot non inviato: ${err.message}`);
      ws.close(1011, 'errore interno');
      return;
    }
    ws.on('message', (buf) => {
      // Solo il renderer manda messaggi che contano: heartbeat e catalogo delle scene.
      if (who.role !== 'renderer') return;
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
    // Letture per renderer e lettori (il pannello riceve lo stato con toPanels).
    broadcast: (msg) => sendTo([...wss.clients].filter((c) => !panels.has(c)), msg),
    command: (msg) => sendTo(renderers, msg),
    toPanels: (msg) => sendTo(panels.keys(), msg),
    clients: () => wss.clients.size,
    renderers: () => renderers.size,
    panels: () => panels.size,
    panelKeys: () => [...new Set(panels.values())],
    // Chiude (1008) i WebSocket del pannello la cui sessione soddisfa predicate; restituisce quanti.
    closePanels(predicate) {
      let n = 0;
      for (const [ws, key] of panels) {
        if (!predicate(key)) continue;
        panels.delete(ws);
        ws.close(1008, 'sessione chiusa');
        n++;
      }
      return n;
    },
    close() {
      for (const client of wss.clients) client.terminate();
      return new Promise((resolve) => wss.close(resolve));
    },
  };
}
