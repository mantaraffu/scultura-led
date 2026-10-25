import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';

const quiet = { info() {}, warn() {}, error() {} };
const repo = fileURLToPath(new URL('..', import.meta.url));
const nextMessage = (ws) => new Promise((resolve) => ws.once('message', (m) => resolve(JSON.parse(m))));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('tempo scaduto');
    await wait(20);
  }
}

async function withScenes({ playlist, files = ['a.js', 'b.js'] }, fn) {
  const root = mkdtempSync(join(tmpdir(), 'app-pl-'));
  const configDir = join(root, 'config');
  const scenesDir = join(root, 'scenes');
  mkdirSync(configDir);
  mkdirSync(scenesDir);
  copyFileSync(join(repo, 'config', 'metrics.json'), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources: [] }));
  for (const f of files) writeFileSync(join(scenesDir, f), 'export default { draw() {} };\n');
  if (playlist !== undefined) {
    writeFileSync(join(configDir, 'playlist.json'), typeof playlist === 'string' ? playlist : JSON.stringify(playlist));
  }
  const app = createApp({ configDir, dataDir: join(root, 'data'), rootDir: repo, scenesDir, port: 0, log: quiet });
  try {
    const { port } = await app.start();
    const get = async (path) => (await fetch(`http://127.0.0.1:${port}${path}`)).json();
    await fn({ port, get, scenesDir });
  } finally {
    await app.stop();
    rmSync(root, { recursive: true, force: true });
  }
}

test('lo snapshot porta la scena corrente della playlist', async () => {
  await withScenes({ playlist: { items: [{ scene: 'b.js', minutes: 1, params: { speed: 2 } }] } }, async ({ port, get }) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
    const snapshot = await nextMessage(ws);
    assert.deepEqual(snapshot.scene, { name: 'b.js', params: { speed: 2 } });
    const status = await get('/api/status');
    assert.equal(status.playlist.scene, 'b.js');
    assert.equal(status.playlist.error, null);
    assert.equal(typeof status.playlist.endsAt, 'string');
    ws.close();
  });
});

test('una scena nuova in scenes/: reload al renderer, non agli altri client', async () => {
  await withScenes({}, async ({ port, get, scenesDir }) => {
    const renderer = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
    const other = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await Promise.all([nextMessage(renderer), nextMessage(other)]);
    const got = [];
    const stray = [];
    renderer.on('message', (m) => got.push(JSON.parse(m)));
    other.on('message', (m) => stray.push(JSON.parse(m)));
    await wait(100);
    writeFileSync(join(scenesDir, 'c.js'), 'export default { draw() {} };\n');
    await until(() => got.some((m) => m.type === 'command' && m.command === 'reload'));
    assert.equal(stray.some((m) => m.type === 'command'), false);
    assert.equal((await get('/api/status')).playlist.available, 3);
    renderer.close();
    other.close();
  });
});

test('playlist.json sbagliato: errore nello stato, girano tutte le scene', async () => {
  await withScenes({ playlist: '{"items": {}}' }, async ({ get }) => {
    const status = await get('/api/status');
    assert.match(status.playlist.error, /items/);
    assert.equal(status.playlist.scene, 'a.js');
  });
});
