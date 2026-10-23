import { createServer } from 'node:http';
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createStore } from './store/store.js';
import { createSource } from './sources/index.js';
import { createRunner } from './sources/runner.js';
import { createHub } from './hub.js';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

export function createApp({ configDir, dataDir, port = 8080, now = () => Date.now(), log = console }) {
  const metrics = readJson(join(configDir, 'metrics.json'));
  const entries = readJson(join(configDir, 'sources.json')).sources.filter((s) => s.enabled);
  const staleAfterMinutes = Object.fromEntries(entries.map((s) => [s.type, s.staleAfterMinutes]));

  mkdirSync(dataDir, { recursive: true });
  const store = createStore({ path: join(dataDir, 'store.db'), metrics, staleAfterMinutes, now });

  const server = createServer((req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(body));
    };
    if (req.method === 'GET' && req.url === '/api/data') return send(200, dataView());
    if (req.method === 'GET' && req.url === '/api/status') return send(200, { sources: statuses(), clients: hub.clients() });
    send(404, { error: 'non trovato' });
  });

  const hub = createHub({
    server,
    log,
    getSnapshot: () => ({ metrics, staleAfterMinutes, readings: store.rows() }),
  });

  function ingest(readings) {
    const fresh = store.add(readings);
    if (fresh.length > 0) hub.broadcast({ type: 'reading', readings: fresh });
    return fresh;
  }

  // Le fonti che non si possono creare restano visibili nello stato con il loro errore.
  const runners = [];
  const broken = [];
  for (const entry of entries) {
    try {
      const source = createSource(entry, { metrics, configDir, now });
      runners.push(createRunner({ source, intervalMs: entry.intervalSeconds * 1000, onReadings: ingest, log, now }));
    } catch (err) {
      log.warn(`Fonte ${entry.type} non avviata: ${err.message}`);
      broken.push({ name: entry.type, ok: false, failures: 0, lastSuccess: null, lastError: err.message });
    }
  }

  const statuses = () => [...runners.map((r) => r.status()), ...broken];

  function dataView() {
    const out = {};
    for (const name of store.list()) {
      const { history, ...rest } = store.get(name);
      out[name] = rest;
    }
    return { generatedAt: new Date(now()).toISOString(), metrics: out, sources: statuses() };
  }

  return {
    store,
    hub,
    ingest,
    async start() {
      await new Promise((resolve) => server.listen(port, resolve));
      await Promise.all(runners.map((r) => r.start()));
      const actual = server.address().port;
      log.info(`Server in ascolto sulla porta ${actual}`);
      return { port: actual };
    },
    async stop() {
      runners.forEach((r) => r.stop());
      await hub.close();
      await new Promise((resolve) => server.close(resolve));
      store.close();
    },
  };
}
