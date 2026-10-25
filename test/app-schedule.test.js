import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';
import { createFakeVx400 } from '../server/vx400/fake.js';

const quiet = { info() {}, warn() {}, error() {} };
const repo = fileURLToPath(new URL('..', import.meta.url));
const REG_DISPLAY = 0x13000004;

async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('tempo scaduto');
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function withApp({ schedule, raw, vx400 }, fn, options = {}) {
  const root = mkdtempSync(join(tmpdir(), 'app-sched-'));
  const configDir = join(root, 'config');
  mkdirSync(configDir);
  copyFileSync(join(repo, 'config', 'metrics.json'), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources: [] }));
  if (raw !== undefined) writeFileSync(join(configDir, 'schedule.json'), raw);
  else if (schedule) writeFileSync(join(configDir, 'schedule.json'), JSON.stringify(schedule));
  if (vx400) writeFileSync(join(configDir, 'vx400.json'), JSON.stringify(vx400));
  const app = createApp({
    configDir, dataDir: join(root, 'data'), rootDir: repo, port: 0, log: quiet,
    vx400Options: { retryMs: 30, maxRetryMs: 100, pingMs: 200, timeoutMs: 200 },
    ...options,
  });
  try {
    const { port } = await app.start();
    const get = async (path) => (await fetch(`http://127.0.0.1:${port}${path}`)).json();
    const command = (body) => fetch(`http://127.0.0.1:${port}/api/command`, {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    await fn({ get, command });
  } finally {
    await app.stop();
    rmSync(root, { recursive: true, force: true });
  }
}

test('riavvio durante il blackout: il VX400 riceve blackout come prima modalità, mai normal prima', async () => {
  const fake = createFakeVx400();
  const vxPort = await fake.listen();
  try {
    await withApp({ schedule: { bands: [{ from: '00:00', blackout: true }] }, vx400: { enabled: true, host: '127.0.0.1', port: vxPort } }, async ({ get }) => {
      await until(() => fake.state.mode === 'blackout');
      const modes = fake.requests.filter((r) => r.register === REG_DISPLAY && r.code === 1).map((r) => r.data[0]);
      assert.equal(modes[0], 0x05);
      const status = await get('/api/status');
      assert.deepEqual(status.display, { brightness: 1, blackout: true });
      assert.equal(status.schedule.on, false);
      assert.equal(status.schedule.origin, 'program');
      assert.equal(status.schedule.from, '00:00');
      assert.equal(status.schedule.error, null);
      assert.equal(typeof status.schedule.since, 'string');
    });
  } finally {
    await fake.close();
  }
});

test('schedule.json sbagliato: errore nello stato, opera al 100%', async () => {
  await withApp({ raw: '{"bands": []}' }, async ({ get }) => {
    const status = await get('/api/status');
    assert.match(status.schedule.error, /almeno un cambio/);
    assert.deepEqual(status.display, { brightness: 1, blackout: false });
  });
});

test('cambio di fascia applicato; un comando manuale resta fino al cambio successivo', async () => {
  let t = Date.parse('2026-01-01T11:59:00Z');
  const schedule = { timezone: 'UTC', bands: [{ from: '00:00', brightness: 1 }, { from: '12:00', brightness: 0.4 }] };
  await withApp({ schedule }, async ({ get, command }) => {
    assert.equal((await get('/api/status')).display.brightness, 1);
    assert.equal((await command({ command: 'brightness', value: 0.7 })).status, 200);
    await new Promise((r) => setTimeout(r, 100));
    assert.equal((await get('/api/status')).display.brightness, 0.7);
    t = Date.parse('2026-01-01T12:01:00Z');
    await until(async () => (await get('/api/status')).display.brightness === 0.4);
  }, { now: () => t, scheduleTickMs: 20 });
});

test('blackout da npm run cmd: opera spenta a mano, resta dopo un riavvio del server', async () => {
  const root = mkdtempSync(join(tmpdir(), 'app-manual-'));
  const configDir = join(root, 'config');
  mkdirSync(configDir);
  copyFileSync(join(repo, 'config', 'metrics.json'), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources: [] }));
  const make = () => createApp({ configDir, dataDir: join(root, 'data'), rootDir: repo, port: 0, log: quiet });
  try {
    let app = make();
    let { port } = await app.start();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/command`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ command: 'blackout', value: true }),
      });
      assert.equal(res.status, 200);
    } finally {
      await app.stop();
    }
    app = make();
    ({ port } = await app.start());
    try {
      const status = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
      assert.equal(status.schedule.origin, 'manual-off');
      assert.deepEqual(status.display, { brightness: 1, blackout: true });
    } finally {
      await app.stop();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
