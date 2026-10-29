import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { createFakeVx400 } from '../server/vx400/fake.js';
import { connectVx400 } from '../server/vx400/client.js';

const quiet = { info() {}, warn() {}, error() {} };
const repo = fileURLToPath(new URL('..', import.meta.url));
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

async function withApp(vx400Config, fn, raw = null, vx400Extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'app-vx-'));
  const configDir = join(root, 'config');
  mkdirSync(configDir);
  copyFileSync(join(repo, 'config', 'metrics.json'), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources: [] }));
  if (raw !== null) writeFileSync(join(configDir, 'vx400.json'), raw);
  else if (vx400Config) writeFileSync(join(configDir, 'vx400.json'), JSON.stringify(vx400Config));
  const app = createApp({
    configDir, dataDir: join(root, 'data'), rootDir: repo, port: 0, log: quiet,
    vx400Options: { retryMs: 30, maxRetryMs: 100, pingMs: 200, timeoutMs: 200, ...vx400Extra },
  });
  try {
    const { port } = await app.start();
    const get = async (path) => (await fetch(`http://127.0.0.1:${port}${path}`)).json();
    const command = (body) => fetch(`http://127.0.0.1:${port}/api/command`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    await fn({ port, get, command });
  } finally {
    await app.stop();
    rmSync(root, { recursive: true, force: true });
  }
}

test('senza vx400.json: VX400 spento, il renderer fa da sé', async () => {
  await withApp(null, async ({ port, get, command }) => {
    const status = await get('/api/status');
    assert.deepEqual(status.vx400, { enabled: false });
    assert.deepEqual(status.display, { brightness: 1, blackout: false });

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
    const snapshot = await new Promise((resolve) => ws.once('message', (m) => resolve(JSON.parse(m))));
    assert.deepEqual(snapshot.display, { softBrightness: 1, softBlackout: false });
    const received = [];
    ws.on('message', (m) => received.push(JSON.parse(m)));

    const res = await command({ command: 'brightness', value: 0.4 });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.deepEqual(body.display, { brightness: 0.4, blackout: false });
    assert.equal(body.vx400Connected, false);
    await until(() => received.some((m) => m.command === 'softBrightness' && m.value === 0.4));
    assert.equal((await command({ command: 'blackout', value: 'forse' })).status, 400);
    assert.equal((await command({ command: 'brightness', value: 'tanta' })).status, 400);
    ws.close();
  });
});

test('con il finto VX400: stato voluto applicato al controller, ripiego quando cade', async () => {
  const fake = createFakeVx400();
  const vxPort = await fake.listen();
  try {
    await withApp({ enabled: true, host: '127.0.0.1', port: vxPort }, async ({ port, get, command }) => {
      await until(async () => (await get('/api/status')).vx400.connected);
      assert.equal(fake.state.brightness, 255);

      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
      const snapshot = await new Promise((resolve) => ws.once('message', (m) => resolve(JSON.parse(m))));
      assert.deepEqual(snapshot.display, { softBrightness: 1, softBlackout: false });
      const received = [];
      ws.on('message', (m) => received.push(JSON.parse(m)));

      await command({ command: 'brightness', value: 0.5 });
      await command({ command: 'blackout', value: true });
      assert.deepEqual([fake.state.brightness, fake.state.mode], [128, 'blackout']);

      fake.set({ silent: true });
      await until(async () => !(await get('/api/status')).vx400.connected);
      await until(() => received.some((m) => m.command === 'softBlackout' && m.value === true));
      assert.ok(received.some((m) => m.command === 'softBrightness' && m.value === 0.5));

      fake.set({ silent: false });
      fake.state.mode = null;
      await until(async () => (await get('/api/status')).vx400.connected);
      assert.equal(fake.state.mode, 'blackout');
      await until(() => received.some((m) => m.command === 'softBlackout' && m.value === false));
      ws.close();
    });
  } finally {
    await fake.close();
  }
});

test('vx400.json con enabled false: driver non avviato', async () => {
  await withApp({ enabled: false, host: '192.168.0.10', port: 5200 }, async ({ get }) => {
    assert.deepEqual((await get('/api/status')).vx400, { enabled: false });
  });
});

test('snapshot con VX400 non raggiungibile porta il ripiego voluto', async () => {
  const fake = createFakeVx400();
  const vxPort = await fake.listen();
  try {
    await withApp({ enabled: true, host: '127.0.0.1', port: vxPort }, async ({ port, get, command }) => {
      await until(async () => (await get('/api/status')).vx400.connected);
      fake.set({ silent: true });
      await until(async () => !(await get('/api/status')).vx400.connected);
      await command({ command: 'brightness', value: 0.5 });
      await command({ command: 'blackout', value: true });
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
      const snapshot = await new Promise((resolve) => ws.once('message', (m) => resolve(JSON.parse(m))));
      assert.deepEqual(snapshot.display, { softBrightness: 0.5, softBlackout: true });
      ws.close();
    });
  } finally {
    await fake.close();
  }
});

test('VX400 che rifiuta il comando: applied false e ripiego sul renderer', async () => {
  const fake = createFakeVx400();
  const vxPort = await fake.listen();
  try {
    await withApp({ enabled: true, host: '127.0.0.1', port: vxPort }, async ({ port, get, command }) => {
      await until(async () => (await get('/api/status')).vx400.connected);
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
      await new Promise((resolve) => ws.once('message', resolve));
      const received = [];
      ws.on('message', (m) => received.push(JSON.parse(m)));
      fake.set({ ack: 2 });
      const res = await command({ command: 'blackout', value: true });
      assert.equal(res.status, 200);
      assert.equal((await res.json()).applied, false);
      await until(() => received.some((m) => m.command === 'softBlackout' && m.value === true));
      await until(async () => !(await get('/api/status')).vx400.connected);
      assert.equal((await get('/api/status')).soft.softBlackout, true);
      fake.set({ ack: 0 });
      await until(async () => (await get('/api/status')).vx400.connected);
      assert.equal(fake.state.mode, 'blackout');
      ws.close();
    });
  } finally {
    await fake.close();
  }
});

test('blackout voluto con VX400 connesso passa anche al renderer', async () => {
  const fake = createFakeVx400();
  const vxPort = await fake.listen();
  try {
    await withApp({ enabled: true, host: '127.0.0.1', port: vxPort }, async ({ get, command }) => {
      await until(async () => (await get('/api/status')).vx400.connected);
      assert.deepEqual((await get('/api/status')).soft, { softBrightness: 1, softBlackout: false });
      await command({ command: 'blackout', value: true });
      assert.deepEqual((await get('/api/status')).soft, { softBrightness: 1, softBlackout: true });
    });
  } finally {
    await fake.close();
  }
});

test('vx400.json con enabled non booleano o porta non valida: VX400 spento con errore', async () => {
  for (const cfg of [
    { enabled: 'sì', host: '127.0.0.1' },
    { enabled: true, host: '127.0.0.1', port: 0 },
    { enabled: true, host: '127.0.0.1', port: 70000 },
    { enabled: true, host: '127.0.0.1', port: '5200' },
    { enabled: true, host: '127.0.0.1', port: 52.5 },
  ]) {
    await withApp(cfg, async ({ get }) => {
      const v = (await get('/api/status')).vx400;
      assert.equal(v.enabled, false, JSON.stringify(cfg));
      assert.equal(typeof v.error, 'string');
    });
  }
});

test('brightness e blackout senza valore: 400', async () => {
  await withApp(null, async ({ command }) => {
    assert.equal((await command({ command: 'brightness' })).status, 400);
    assert.equal((await command({ command: 'blackout' })).status, 400);
  });
});

test('vx400.json non valido: il server parte con VX400 spento e lo segnala', async () => {
  await withApp({ enabled: true }, async ({ get }) => {
    const v = (await get('/api/status')).vx400;
    assert.equal(v.enabled, false);
    assert.equal(typeof v.error, 'string');
  });
  await withApp(null, async ({ get }) => {
    const v = (await get('/api/status')).vx400;
    assert.equal(v.enabled, false);
    assert.equal(typeof v.error, 'string');
  }, '{ non json');
});

test('MCTRL660 via USB: solo luminosità, il blackout è luminosità 0, niente pattern del controller', async () => {
  const fake = createFakeVx400();
  const vxPort = await fake.listen();
  const opened = [];
  // La porta seriale finta passa per il finto controller TCP.
  const connect = (opts) => {
    opened.push(opts);
    return connectVx400({ host: '127.0.0.1', port: vxPort, timeoutMs: opts.timeoutMs });
  };
  try {
    await withApp({ enabled: true, model: 'mctrl660', serial: '/dev/cu.usbserial-TEST' }, async ({ get, command }) => {
      await until(async () => (await get('/api/status')).vx400.connected);
      const v = (await get('/api/status')).vx400;
      assert.equal(v.controller, 'MCTRL660');
      assert.equal(v.path, '/dev/cu.usbserial-TEST');
      assert.equal(v.baudRate, 1048576);
      assert.equal(opened[0].path, '/dev/cu.usbserial-TEST');
      assert.deepEqual([fake.state.brightness, fake.state.mode], [255, null]);

      await command({ command: 'brightness', value: 0.5 });
      assert.equal(fake.state.brightness, 128);
      await command({ command: 'blackout', value: true });
      assert.deepEqual([fake.state.brightness, fake.state.mode], [0, null]);
      await command({ command: 'blackout', value: false });
      assert.equal(fake.state.brightness, 128);
    }, null, { connect });
  } finally {
    await fake.close();
  }
});

test('vx400.json con model o serial non validi: controller spento con errore', async () => {
  for (const cfg of [
    { enabled: true, model: 'vx1000', host: '127.0.0.1' },
    { enabled: true, model: 'mctrl660', serial: '' },
    { enabled: true, model: 'mctrl660', serial: '/dev/x', baudRate: 'veloce' },
  ]) {
    await withApp(cfg, async ({ get }) => {
      const v = (await get('/api/status')).vx400;
      assert.equal(v.enabled, false, JSON.stringify(cfg));
      assert.equal(typeof v.error, 'string');
    });
  }
});
