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
