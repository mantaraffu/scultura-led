import WebSocket from 'ws';

// Chrome DevTools Protocol, quanto basta: trovare la pagina del renderer e mandarle comandi.
export async function findPage({ port, host = '127.0.0.1', match = '/renderer/', timeoutMs = 3000 }) {
  let targets;
  try {
    const res = await fetch(`http://${host}:${port}/json/list`, { signal: AbortSignal.timeout(timeoutMs) });
    targets = await res.json();
  } catch (err) {
    throw new Error(`CDP: Chrome non risponde sulla porta ${port} (${err.message})`);
  }
  const pages = targets.filter((t) => t.type === 'page' && t.webSocketDebuggerUrl);
  const page = pages.find((t) => String(t.url).includes(match)) ?? pages[0];
  if (!page) throw new Error('CDP: nessuna pagina aperta');
  return page;
}

export function openSession(wsUrl, { timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    const pending = new Map();
    let id = 0;
    let open = false;
    const failAll = (err) => {
      for (const p of pending.values()) {
        clearTimeout(p.timer);
        p.reject(err);
      }
      pending.clear();
    };
    const timer = setTimeout(() => {
      ws.terminate();
      reject(new Error('CDP: connessione scaduta'));
    }, timeoutMs);
    ws.on('error', (err) => {
      clearTimeout(timer);
      if (!open) reject(new Error(`CDP: ${err.message}`));
      failAll(new Error(`CDP: ${err.message}`));
    });
    ws.on('close', () => failAll(new Error('CDP: connessione chiusa')));
    ws.on('message', (buf) => {
      let msg;
      try { msg = JSON.parse(buf); } catch { return; }
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      clearTimeout(p.timer);
      if (msg.error) p.reject(new Error(`CDP: ${msg.error.message}`));
      else p.resolve(msg.result ?? {});
    });
    ws.on('open', () => {
      open = true;
      clearTimeout(timer);
      resolve({
        call(method, params = {}) {
          return new Promise((res, rej) => {
            const n = ++id;
            const t = setTimeout(() => {
              pending.delete(n);
              rej(new Error(`CDP: ${method} senza risposta`));
            }, timeoutMs);
            pending.set(n, { resolve: res, reject: rej, timer: t });
            ws.send(JSON.stringify({ id: n, method, params }));
          });
        },
        close: () => ws.close(),
        // true se la connessione è caduta (es. Chrome chiuso o riavviato).
        get closed() {
          return ws.readyState === WebSocket.CLOSING || ws.readyState === WebSocket.CLOSED;
        },
      });
    });
  });
}

// Ricarica la pagina del renderer: funziona anche se il suo WebSocket verso il server è caduto.
export async function reloadPage({ port, host, timeoutMs = 5000 }) {
  const page = await findPage({ port, host, timeoutMs });
  const session = await openSession(page.webSocketDebuggerUrl, { timeoutMs });
  try {
    await session.call('Page.reload', { ignoreCache: true });
  } finally {
    session.close();
  }
}
