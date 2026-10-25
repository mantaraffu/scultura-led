import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { WebSocketServer } from 'ws';
import { findPage, openSession, reloadPage } from '../../server/supervisor/cdp.js';

// Finto Chrome: /json/list e un WebSocket di pagina che risponde con respond(msg).
async function fakeChrome({ pages = true, respond = () => ({ result: {} }) } = {}) {
  const calls = [];
  let port;
  const server = createServer((req, res) => {
    if (req.url !== '/json/list') {
      res.writeHead(404);
      return res.end();
    }
    const list = [{ type: 'service_worker', url: 'chrome://x' }];
    if (pages) {
      list.push({ type: 'page', url: 'http://127.0.0.1:8080/renderer/', webSocketDebuggerUrl: `ws://127.0.0.1:${port}/devtools/page/1` });
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(list));
  });
  const wss = new WebSocketServer({ server, path: '/devtools/page/1' });
  wss.on('connection', (ws) => ws.on('message', (buf) => {
    const msg = JSON.parse(buf);
    calls.push(msg);
    const reply = respond(msg);
    if (reply) ws.send(JSON.stringify({ id: msg.id, ...reply }));
  }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
  return {
    port,
    calls,
    async close() {
      for (const c of wss.clients) c.terminate();
      await new Promise((r) => wss.close(r));
      await new Promise((r) => server.close(r));
    },
  };
}

test('reloadPage manda Page.reload alla pagina del renderer', async () => {
  const chrome = await fakeChrome();
  try {
    await reloadPage({ port: chrome.port });
    assert.equal(chrome.calls.length, 1);
    assert.equal(chrome.calls[0].method, 'Page.reload');
    assert.deepEqual(chrome.calls[0].params, { ignoreCache: true });
  } finally {
    await chrome.close();
  }
});

test('sessione: più chiamate, risultati ed errori', async () => {
  const chrome = await fakeChrome({
    respond: (m) => (m.method === 'Runtime.evaluate' ? { result: { result: { value: 3 } } } : { error: { message: 'boom' } }),
  });
  try {
    const page = await findPage({ port: chrome.port });
    const session = await openSession(page.webSocketDebuggerUrl);
    assert.deepEqual(await session.call('Runtime.evaluate', { expression: '1+2' }), { result: { value: 3 } });
    await assert.rejects(session.call('Page.reload'), /CDP: boom/);
    session.close();
  } finally {
    await chrome.close();
  }
});

test('nessuna risposta, nessuna pagina, Chrome spento: errori', async () => {
  const mute = await fakeChrome({ respond: () => null });
  try {
    await assert.rejects(reloadPage({ port: mute.port, timeoutMs: 100 }), /CDP: Page.reload senza risposta/);
  } finally {
    await mute.close();
  }
  const empty = await fakeChrome({ pages: false });
  try {
    await assert.rejects(reloadPage({ port: empty.port }), /CDP: nessuna pagina/);
  } finally {
    await empty.close();
  }
  await assert.rejects(reloadPage({ port: empty.port, timeoutMs: 300 }), /CDP:/);
});
