import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import WebSocket from 'ws';
import { createHub } from '../server/hub.js';

async function setup(opts) {
  const warnings = [];
  const server = createServer();
  const hub = createHub({ server, log: { warn: (m) => warnings.push(m) }, ...opts });
  await new Promise((resolve) => server.listen(0, resolve));
  const url = `ws://127.0.0.1:${server.address().port}/ws`;
  const stop = async () => { await hub.close(); await new Promise((resolve) => server.close(resolve)); };
  return { hub, url, warnings, stop };
}

const nextMessage = (ws) => new Promise((resolve) => ws.once('message', (m) => resolve(JSON.parse(m))));
// Codice di chiusura; 'aperto' se il WebSocket non si chiude entro ms.
const closeCode = (ws, ms = 2000) => new Promise((resolve) => {
  const timer = setTimeout(() => { ws.terminate(); resolve('aperto'); }, ms);
  ws.once('close', (c) => { clearTimeout(timer); resolve(c); });
});

test('onHeartbeat che lancia: registrato, il server e il client restano vivi', async () => {
  const h = await setup({ getSnapshot: () => ({ readings: [] }), isRenderer: () => true, onHeartbeat: () => { throw new Error('boom'); } });
  try {
    const ws = new WebSocket(h.url);
    await nextMessage(ws);
    ws.send(JSON.stringify({ type: 'heartbeat' }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.match(h.warnings.join(), /boom/);
    assert.equal(ws.readyState, WebSocket.OPEN);
    h.hub.broadcast({ type: 'x' });
    assert.equal((await nextMessage(ws)).type, 'x');
    ws.close();
  } finally {
    await h.stop();
  }
});

test('getSnapshot che lancia: registrato, il server resta vivo', async () => {
  let fail = true;
  const h = await setup({ getSnapshot: () => { if (fail) throw new Error('snap'); return { readings: [] }; } });
  try {
    const bad = new WebSocket(h.url);
    await new Promise((resolve) => bad.once('close', resolve));
    assert.match(h.warnings.join(), /snap/);
    fail = false;
    const ok = new WebSocket(h.url);
    assert.equal((await nextMessage(ok)).type, 'snapshot');
    ok.close();
  } finally {
    await h.stop();
  }
});

test('messaggio oltre 2 MB: connessione chiusa, server vivo', async () => {
  const h = await setup({ getSnapshot: () => ({ readings: [] }) });
  try {
    const ws = new WebSocket(h.url);
    await nextMessage(ws);
    const closed = new Promise((resolve) => ws.once('close', resolve));
    ws.send('x'.repeat(2 * 1024 * 1024 + 1));
    await closed;
    const ok = new WebSocket(h.url);
    assert.equal((await nextMessage(ok)).type, 'snapshot');
    ok.close();
  } finally {
    await h.stop();
  }
});

test('heartbeat dei client non renderer ignorati; comandi solo ai renderer', async () => {
  const beats = [];
  const h = await setup({
    getSnapshot: () => ({ readings: [] }),
    onHeartbeat: (m) => beats.push(m),
    isRenderer: (req) => req.url.includes('role=renderer'),
  });
  try {
    const renderer = new WebSocket(`${h.url}?role=renderer`);
    const other = new WebSocket(h.url);
    await Promise.all([nextMessage(renderer), nextMessage(other)]);
    assert.equal(h.hub.clients(), 2);
    assert.equal(h.hub.renderers(), 1);

    other.send(JSON.stringify({ type: 'heartbeat', fps: 1 }));
    renderer.send(JSON.stringify({ type: 'heartbeat', fps: 2 }));
    await new Promise((r) => setTimeout(r, 50));
    assert.deepEqual(beats.map((b) => b.fps), [2]);

    const stray = [];
    other.on('message', (m) => stray.push(JSON.parse(m)));
    const got = nextMessage(renderer);
    h.hub.command({ type: 'command', command: 'reload' });
    assert.deepEqual(await got, { type: 'command', command: 'reload' });
    const both = Promise.all([nextMessage(renderer), nextMessage(other)]);
    h.hub.broadcast({ type: 'reading', readings: [] });
    await both;
    assert.deepEqual(stray, [{ type: 'reading', readings: [] }]);

    renderer.close();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(h.hub.renderers(), 0);
    other.close();
  } finally {
    await h.stop();
  }
});

test('isRenderer che lancia: client normale, avviso nel log', async () => {
  const h = await setup({ getSnapshot: () => ({ readings: [] }), isRenderer: () => { throw new Error('rotto'); } });
  try {
    const ws = new WebSocket(h.url);
    await nextMessage(ws);
    assert.equal(h.hub.renderers(), 0);
    assert.match(h.warnings.join(), /rotto/);
    ws.close();
  } finally {
    await h.stop();
  }
});

test('catalogo delle scene: accettato solo dal renderer', async () => {
  const got = [];
  let renderer = true;
  const h = await setup({ getSnapshot: () => ({}), isRenderer: () => renderer, onCatalog: (scenes) => got.push(scenes) });
  try {
    const r = new WebSocket(h.url);
    await nextMessage(r);
    r.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'a.js' }] }));
    renderer = false;
    const other = new WebSocket(h.url);
    await nextMessage(other);
    other.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'b.js' }] }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(got, [[{ file: 'a.js' }]]);
    r.close();
    other.close();
  } finally {
    await h.stop();
  }
});

test('client non ammesso (canRead false): chiuso con 1008; il renderer resta ammesso', async () => {
  const h = await setup({ getSnapshot: () => ({ readings: [] }), canRead: () => false, isRenderer: (req) => req.url.includes('role=renderer') });
  try {
    const ws = new WebSocket(h.url);
    const code = await new Promise((resolve) => ws.once('close', (c) => resolve(c)));
    assert.equal(code, 1008);
    const r = new WebSocket(`${h.url}?role=renderer`);
    assert.equal((await nextMessage(r)).type, 'snapshot');
    r.close();
  } finally {
    await h.stop();
  }
});

test('pannello: messaggio di benvenuto, toPanels, niente letture, chiusura segnalata con la chiave', async () => {
  const closed = [];
  const h = await setup({
    getSnapshot: () => ({ readings: [] }),
    isPanel: (req) => (req.url.includes('role=panel') ? 'chiave-1' : null),
    panelHello: () => ({ type: 'state', state: { ciao: 1 } }),
    onPanelClose: (key) => closed.push(key),
  });
  try {
    const p = new WebSocket(`${h.url}?role=panel`);
    assert.deepEqual(await nextMessage(p), { type: 'state', state: { ciao: 1 } });
    const reader = new WebSocket(h.url);
    assert.equal((await nextMessage(reader)).type, 'snapshot');
    assert.equal(h.hub.panels(), 1);
    assert.deepEqual(h.hub.panelKeys(), ['chiave-1']);
    const got = [];
    p.on('message', (m) => got.push(JSON.parse(m).type));
    h.hub.broadcast({ type: 'reading' });
    h.hub.toPanels({ type: 'state' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(got, ['state']);
    p.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(closed, ['chiave-1']);
    assert.equal(h.hub.panels(), 0);
    reader.close();
  } finally {
    await h.stop();
  }
});

test('role=panel senza sessione valida: chiuso con 1008, niente ripiego su lettore', async () => {
  const h = await setup({ getSnapshot: () => ({ readings: [] }), isPanel: () => null, canRead: () => true });
  try {
    const ws = new WebSocket(`${h.url}?role=panel`);
    const got = [];
    ws.on('message', (m) => got.push(m));
    assert.equal(await closeCode(ws), 1008);
    assert.deepEqual(got, []);
    const reader = new WebSocket(h.url);
    assert.equal((await nextMessage(reader)).type, 'snapshot');
    reader.close();
  } finally {
    await h.stop();
  }
});

test('closePanels: chiude con 1008 solo i pannelli la cui chiave soddisfa il criterio', async () => {
  const h = await setup({
    getSnapshot: () => ({ readings: [] }),
    isPanel: (req) => new URL(req.url, 'http://x').searchParams.get('k'),
    panelHello: () => ({ type: 'state' }),
  });
  try {
    const a = new WebSocket(`${h.url}?role=panel&k=a`);
    const b = new WebSocket(`${h.url}?role=panel&k=b`);
    const reader = new WebSocket(h.url);
    await Promise.all([nextMessage(a), nextMessage(b), nextMessage(reader)]);
    const code = closeCode(a);
    assert.equal(h.hub.closePanels((key) => key === 'a'), 1);
    assert.equal(await code, 1008);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(b.readyState, WebSocket.OPEN);
    assert.equal(reader.readyState, WebSocket.OPEN);
    assert.deepEqual(h.hub.panelKeys(), ['b']);
    b.close();
    reader.close();
  } finally {
    await h.stop();
  }
});
