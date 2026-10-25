import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createApp, isLocalAddress, isRendererRequest } from '../server/app.js';

const quiet = { info() {}, warn() {}, error() {} };
const repo = fileURLToPath(new URL('..', import.meta.url));
const nextMessage = (ws) => new Promise((resolve) => ws.once('message', (m) => resolve(JSON.parse(m))));

async function until(fn, ms = 2000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('tempo scaduto');
    await new Promise((r) => setTimeout(r, 20));
  }
}

// GET con il percorso così com'è (fetch normalizzerebbe i "..").
const rawGet = (port, path) => new Promise((resolve, reject) => {
  request({ host: '127.0.0.1', port, path }, (res) => {
    const chunks = [];
    res.on('data', (c) => chunks.push(c));
    res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
  }).on('error', reject).end();
});

// fetch non permette di impostare Origin: uso http.request.
const rawPost = (port, path, headers, body) => new Promise((resolve, reject) => {
  const req = request({ host: '127.0.0.1', port, path, method: 'POST', headers }, (res) => {
    res.resume();
    res.on('end', () => resolve(res.statusCode));
  });
  req.on('error', reject);
  req.end(body);
});

async function withApp({ layout, scenes } = {}, fn) {
  const root = mkdtempSync(join(tmpdir(), 'app-r-'));
  const configDir = join(root, 'config');
  mkdirSync(configDir);
  copyFileSync(join(repo, 'config', 'metrics.json'), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources: [] }));
  if (layout !== undefined) writeFileSync(join(configDir, 'layout.json'), layout);
  let rootDir = repo;
  if (scenes) {
    rootDir = root;
    mkdirSync(join(root, 'scenes'));
    for (const f of scenes) writeFileSync(join(root, 'scenes', f), 'export default {}');
  }
  const app = createApp({ configDir, dataDir: join(root, 'data'), rootDir, port: 0, log: quiet });
  try {
    const { port } = await app.start();
    await fn(port);
  } finally {
    await app.stop();
    rmSync(root, { recursive: true, force: true });
  }
}

test('serve renderer, codice condiviso e p5; mai la cartella config', async () => {
  await withApp({}, async (port) => {
    const home = await fetch(`http://127.0.0.1:${port}/`, { redirect: 'manual' });
    assert.equal(home.status, 302);
    assert.equal(home.headers.get('location'), '/renderer/');
    for (const path of ['/shared/layout.js', '/renderer/engine.js', '/vendor/p5/p5.min.js']) {
      const res = await rawGet(port, path);
      assert.equal(res.status, 200, path);
      assert.equal(res.headers['content-type'], 'text/javascript; charset=utf-8', path);
    }
    for (const path of ['/config/metrics.json', '/renderer/%2e%2e/config/metrics.json', '/renderer/..%2fconfig%2fmetrics.json', '/renderer/../config/metrics.json']) {
      assert.equal((await rawGet(port, path)).status, 404, path);
    }
  });
});

test('snapshot con il layout; layout.json non valido → predefinito e errore nello stato', async () => {
  await withApp({ layout: '{"columnOrder":[3,2,1,0]}' }, async (port) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const snap = await nextMessage(ws);
    assert.deepEqual(snap.layout.columnOrder, [3, 2, 1, 0]);
    const status = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
    assert.equal(status.layoutError, null);
    assert.equal(status.renderer, null);
    ws.close();
  });
  await withApp({ layout: '{"columnOrder":[0,0,1,2]}' }, async (port) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const snap = await nextMessage(ws);
    assert.deepEqual(snap.layout.columnOrder, [0, 1, 2, 3]);
    const status = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
    assert.match(status.layoutError, /columnOrder/);
    ws.close();
  });
});

test('/api/scenes elenca i .js in ordine, senza bozze né file nascosti; catalogo dal renderer', async () => {
  await withApp({ scenes: ['b.js', 'a.js', '_bozza.js', '.x.js', 'note.txt'] }, async (port) => {
    const get = async () => (await fetch(`http://127.0.0.1:${port}/api/scenes`)).json();
    let body = await get();
    assert.deepEqual(body.scenes, ['a.js', 'b.js']);
    assert.deepEqual(body.catalog.map((s) => [s.file, s.name]), [['a.js', 'a.js'], ['b.js', 'b.js']]);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
    await nextMessage(ws);
    ws.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'a.js', name: 'Alfa', params: { v: { min: 0, max: 1, default: 0 } } }] }));
    body = await until(async () => {
      const b = await get();
      return b.catalog[0].name === 'Alfa' ? b : null;
    });
    assert.equal(body.catalog[0].params.v.type, 'number');
    assert.equal(body.catalog[1].name, 'b.js');
    ws.close();
  });
});

test('heartbeat: stato del renderer e miniatura', async () => {
  await withApp({}, async (port) => {
    assert.equal((await fetch(`http://127.0.0.1:${port}/api/thumbnail`)).status, 404);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
    await nextMessage(ws);
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
    ws.send(JSON.stringify({
      type: 'heartbeat', fps: 58, scene: 'a.js', testPattern: null, blackout: false, brightness: 1,
      frameErrors: { count: 3, message: 'y'.repeat(1000) },
      errors: [{ scene: 'b.js', message: 'x'.repeat(1000), at: '2026-10-24T10:00:00.000Z' }],
      thumbnail: `data:image/jpeg;base64,${jpeg.toString('base64')}`,
    }));
    const status = await until(async () => {
      const s = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
      return s.renderer ? s : null;
    });
    assert.equal(status.renderer.fps, 58);
    assert.equal(status.renderer.scene, 'a.js');
    assert.equal(status.renderer.errors[0].message.length, 300);
    assert.equal(status.renderer.frameErrors.count, 3);
    assert.equal(status.renderer.frameErrors.message.length, 300);
    assert.equal(typeof status.renderer.lastHeartbeat, 'string');
    const thumb = await fetch(`http://127.0.0.1:${port}/api/thumbnail`);
    assert.equal(thumb.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(Buffer.from(await thumb.arrayBuffer()), jpeg);

    ws.send(JSON.stringify({ type: 'heartbeat', fps: 30, scene: 'a.js', thumbnail: 'data:image/png;base64,AAAA' }));
    await until(async () => (await (await fetch(`http://127.0.0.1:${port}/api/status`)).json()).renderer.fps === 30);
    assert.deepEqual((await (await fetch(`http://127.0.0.1:${port}/api/status`)).json()).renderer.frameErrors, { count: 0, message: null });
    assert.deepEqual(Buffer.from(await (await fetch(`http://127.0.0.1:${port}/api/thumbnail`)).arrayBuffer()), jpeg);
    ws.close();
  });
});

test('POST /api/command da questo computer arriva al renderer', async () => {
  await withApp({}, async (port) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
    await nextMessage(ws);
    const post = (body) => fetch(`http://127.0.0.1:${port}/api/command`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body,
    });
    const got = nextMessage(ws);
    const res = await post(JSON.stringify({ command: 'testPattern', name: 'columns' }));
    assert.equal(res.status, 200);
    assert.deepEqual(await got, { command: 'testPattern', name: 'columns', type: 'command' });
    assert.equal((await post(JSON.stringify({ command: 'formatta' }))).status, 400);
    assert.equal((await post('{non json')).status, 400);

    // Niente comandi da pagine web (Origin) né con content-type "semplice".
    const stray = [];
    ws.on('message', (m) => stray.push(m));
    const url = `http://127.0.0.1:${port}/api/command`;
    const body = JSON.stringify({ command: 'softBlackout', value: true });
    const plain = await fetch(url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body });
    assert.equal(plain.status, 415);
    const evil = await rawPost(port, '/api/command', { 'content-type': 'application/json', origin: 'http://evil.example' }, body);
    assert.equal(evil, 403);
    await new Promise((r) => setTimeout(r, 100));
    assert.deepEqual(stray, []);
    ws.close();
  });
});

test('isLocalAddress', () => {
  for (const a of ['127.0.0.1', '::1', '::ffff:127.0.0.1']) assert.equal(isLocalAddress(a), true, a);
  for (const a of ['192.168.1.20', '::ffff:192.168.1.20', undefined]) assert.equal(isLocalAddress(a), false, String(a));
});

test('heartbeat da un client che non si dichiara renderer: ignorato', async () => {
  await withApp({}, async (port) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await nextMessage(ws);
    ws.send(JSON.stringify({ type: 'heartbeat', fps: 58, scene: 'a.js' }));
    await new Promise((r) => setTimeout(r, 100));
    const status = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
    assert.equal(status.renderer, null);
    assert.equal(status.renderers, 0);
    ws.close();
  });
});

test('isRendererRequest: locale, role=renderer, Origin assente o uguale al server', () => {
  const req = ({ addr = '127.0.0.1', url = '/ws?role=renderer', origin } = {}) => ({
    socket: { remoteAddress: addr },
    url,
    headers: { host: '127.0.0.1:8080', ...(origin ? { origin } : {}) },
  });
  assert.equal(isRendererRequest(req()), true);
  assert.equal(isRendererRequest(req({ origin: 'http://127.0.0.1:8080' })), true);
  assert.equal(isRendererRequest(req({ addr: '192.168.1.5' })), false);
  assert.equal(isRendererRequest(req({ url: '/ws' })), false);
  assert.equal(isRendererRequest(req({ url: '/ws?role=panel' })), false);
  assert.equal(isRendererRequest(req({ origin: 'http://evil.example' })), false);
  assert.equal(isRendererRequest(req({ origin: 'http://127.0.0.1:9999' })), false);
});
