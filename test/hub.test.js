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

test('onHeartbeat che lancia: registrato, il server e il client restano vivi', async () => {
  const h = await setup({ getSnapshot: () => ({ readings: [] }), onHeartbeat: () => { throw new Error('boom'); } });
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
