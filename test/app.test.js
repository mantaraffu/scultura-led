import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';

const quiet = { info() {}, warn() {}, error() {} };

function setup(sources) {
  const root = mkdtempSync(join(tmpdir(), 'app-'));
  const configDir = join(root, 'config');
  mkdirSync(configDir);
  copyFileSync(new URL('../config/metrics.json', import.meta.url), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources }));
  return { root, configDir, dataDir: join(root, 'data') };
}

const nextMessage = (ws) => new Promise((resolve) => ws.once('message', (m) => resolve(JSON.parse(m))));

test('il simulatore riempie lo store; snapshot via WebSocket e dati via HTTP', async () => {
  const dirs = setup([
    { type: 'simulator', enabled: true, intervalSeconds: 60, staleAfterMinutes: 5, sensors: ['A'] },
    { type: 'widata', enabled: true, intervalSeconds: 120, staleAfterMinutes: 30, credentials: 'widata.json', metricMap: {} },
    { type: 'replay', enabled: false, file: 'x.csv' },
  ]);
  const app = createApp({ ...dirs, port: 0, log: quiet });
  try {
    const { port } = await app.start();

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    const snap = await nextMessage(ws);
    assert.equal(snap.type, 'snapshot');
    assert.equal(snap.readings.length, 11); // 11 grandezze × 1 sensore
    assert.equal(snap.staleAfterMinutes.simulator, 5);
    assert.ok(snap.metrics.pm10);

    const data = await (await fetch(`http://127.0.0.1:${port}/api/data`)).json();
    assert.equal(typeof data.metrics.temperature.value, 'number');
    assert.equal(data.metrics.temperature.history, undefined);
    const widata = data.sources.find((s) => s.name === 'widata');
    assert.equal(widata.ok, false);
    assert.match(widata.lastError, /widata\.json/);
    assert.equal(data.sources.some((s) => s.name === 'replay'), false);

    ws.close();
  } finally {
    await app.stop();
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('le nuove letture arrivano come messaggio reading', async () => {
  const dirs = setup([{ type: 'simulator', enabled: true, intervalSeconds: 60, staleAfterMinutes: 5, sensors: ['A'] }]);
  const app = createApp({ ...dirs, port: 0, log: quiet });
  try {
    const { port } = await app.start();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await nextMessage(ws); // snapshot
    app.ingest([{ source: 'simulator', sensor: 'A', metric: 'pm10', value: 7, ts: new Date().toISOString(), trend: null }]);
    const msg = await nextMessage(ws);
    assert.equal(msg.type, 'reading');
    assert.equal(msg.readings[0].value, 7);
    ws.close();
  } finally {
    await app.stop();
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('un frame non valido di un client non abbatte il server', async () => {
  const dirs = setup([{ type: 'simulator', enabled: true, intervalSeconds: 60, staleAfterMinutes: 5, sensors: ['A'] }]);
  const app = createApp({ ...dirs, port: 0, log: quiet });
  try {
    const { port } = await app.start();
    const bad = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await nextMessage(bad); // snapshot
    const good = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await nextMessage(good);

    // Frame di testo mascherato con payload UTF-8 non valido (0xff).
    const mask = Buffer.from([1, 2, 3, 4]);
    const frame = Buffer.concat([Buffer.from([0x81, 0x81]), mask, Buffer.from([0xff ^ mask[0]])]);
    const closed = new Promise((resolve) => bad.once('close', resolve));
    bad._socket.write(frame);
    await closed;

    app.ingest([{ source: 'simulator', sensor: 'A', metric: 'pm10', value: 9, ts: new Date().toISOString(), trend: null }]);
    const msg = await nextMessage(good);
    assert.equal(msg.readings[0].value, 9);
    good.close();
  } finally {
    await app.stop();
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('widata.json malformato: password e percorso non compaiono in lastError né nel log', async () => {
  const dirs = setup([
    { type: 'widata', enabled: true, intervalSeconds: 120, staleAfterMinutes: 30, credentials: 'widata.json', metricMap: {} },
  ]);
  writeFileSync(join(dirs.configDir, 'widata.json'), '{"email": "a@b.it", "password": "SegretissimaPw123" oops}');
  const logged = [];
  const log = { info: (m) => logged.push(m), warn: (m) => logged.push(m), error: (m) => logged.push(m) };
  const app = createApp({ ...dirs, port: 0, log });
  try {
    const { port } = await app.start();
    const text = await (await fetch(`http://127.0.0.1:${port}/api/data`)).text();
    const status = await (await fetch(`http://127.0.0.1:${port}/api/status`)).text();
    for (const out of [text, status, logged.join('\n')]) {
      assert.ok(!out.includes('SegretissimaPw123'));
      assert.ok(!out.includes(dirs.root));
    }
    assert.match(JSON.parse(text).sources[0].lastError, /widata\.json/);
  } finally {
    await app.stop();
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('/kit/ risponde solo quando createApp riceve kitDir', async () => {
  const dirs = setup([{ type: 'simulator', enabled: true, intervalSeconds: 60, staleAfterMinutes: 5, sensors: ['A'] }]);
  const kitDir = join(dirs.root, 'kit');
  mkdirSync(kitDir);
  writeFileSync(join(kitDir, 'index.html'), '<!doctype html><title>Kit</title>');
  const withKit = createApp({ ...dirs, kitDir, port: 0, log: quiet });
  try {
    const { port } = await withKit.start();
    const res = await fetch(`http://127.0.0.1:${port}/kit/`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Kit/);
  } finally {
    await withKit.stop();
  }
  const withoutKit = createApp({ ...dirs, port: 0, log: quiet });
  try {
    const { port } = await withoutKit.start();
    const res = await fetch(`http://127.0.0.1:${port}/kit/`);
    assert.equal(res.status, 404);
  } finally {
    await withoutKit.stop();
  }
  const missingBuild = createApp({ ...dirs, kitDir: join(dirs.root, 'manca'), port: 0, log: quiet });
  try {
    const { port } = await missingBuild.start();
    const res = await fetch(`http://127.0.0.1:${port}/kit/`);
    assert.equal(res.status, 503);
    assert.match(await res.text(), /npm run kit:build/);
  } finally {
    await missingBuild.stop();
    rmSync(dirs.root, { recursive: true, force: true });
  }
});
