import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';

const quiet = { info() {}, warn() {}, error() {} };
const repo = fileURLToPath(new URL('..', import.meta.url));

async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('tempo scaduto');
    await new Promise((r) => setTimeout(r, 20));
  }
}

function makeRoot(supervisor, sources = []) {
  const root = mkdtempSync(join(tmpdir(), 'app-sup-'));
  const configDir = join(root, 'config');
  mkdirSync(configDir);
  copyFileSync(join(repo, 'config', 'metrics.json'), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources }));
  if (supervisor !== undefined) writeFileSync(join(configDir, 'supervisor.json'), supervisor);
  return { root, configDir };
}

test('supervisore acceso: Chrome sulla pagina del renderer, heartbeat ricevuti, chiuso allo stop', async () => {
  const { root, configDir } = makeRoot(JSON.stringify({ enabled: true, kiosk: false, debugPort: 9555, reboot: false }));
  const launched = [];
  const closed = [];
  const app = createApp({
    configDir, dataDir: join(root, 'data'), rootDir: repo, port: 0, log: quiet,
    supervisorOptions: {
      launch: ({ args }) => {
        launched.push(args);
        const c = new EventEmitter();
        c.pid = 1;
        return c;
      },
      close: async (c) => { closed.push(c?.pid ?? null); },
      killOrphans: async () => {},
      cleanExit: () => {},
      reload: async () => {},
      restartMac: async () => {},
    },
  });
  try {
    const { port } = await app.start();
    const args = launched[0];
    const target = new URL(args.at(-1));
    assert.equal(`${target.origin}${target.pathname}`, `http://127.0.0.1:${port}/renderer/`);
    const token = target.searchParams.get('token');
    assert.match(token, /^[0-9a-f]{32}$/);
    assert.ok(args.includes('--remote-debugging-port=9555'));
    assert.equal(args.includes('--kiosk'), false);
    assert.ok(args.includes(`--user-data-dir=${join(root, 'data', 'chrome-profile')}`));

    // Senza il codice giusto il server non lo considera il renderer: heartbeat ignorati.
    const intruder = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer&token=sbagliato`);
    await new Promise((r) => intruder.once('message', r));
    intruder.send(JSON.stringify({ type: 'heartbeat', fps: 60, scene: 'barre.js', frameErrors: { count: 0 } }));
    await new Promise((r) => setTimeout(r, 100));
    const before = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
    assert.equal(before.supervisor.lastHealthy, null);
    assert.equal(before.renderers, 0);
    intruder.close();

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer&token=${token}`);
    await new Promise((r) => ws.once('message', r));
    ws.send(JSON.stringify({ type: 'heartbeat', fps: 60, scene: 'barre.js', frameErrors: { count: 0 } }));
    const status = await until(async () => {
      const s = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
      return s.supervisor.lastHealthy ? s : null;
    });
    assert.equal(status.supervisor.enabled, true);
    assert.equal(status.supervisor.running, true);
    ws.close();
  } finally {
    await app.stop();
    rmSync(root, { recursive: true, force: true });
  }
  assert.deepEqual(closed, [1]);
});

test('senza supervisor.json il supervisore è spento; con un file sbagliato è spento con errore', async () => {
  for (const [file, error] of [[undefined, null], ['{"enabled": "si"}', /enabled/]]) {
    const { root, configDir } = makeRoot(file);
    const app = createApp({ configDir, dataDir: join(root, 'data'), rootDir: repo, port: 0, log: quiet });
    try {
      const { port } = await app.start();
      const { supervisor } = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
      assert.equal(supervisor.enabled, false);
      if (error === null) assert.equal(supervisor.error, null);
      else assert.match(supervisor.error, error);
    } finally {
      await app.stop();
      rmSync(root, { recursive: true, force: true });
    }
  }
});

const ON = JSON.stringify({ enabled: true, kiosk: false, debugPort: 9555, reboot: false });

function fakeChrome(launched) {
  return {
    launch: ({ args }) => {
      launched.push(args);
      const c = new EventEmitter();
      c.pid = 1;
      return c;
    },
    close: async () => {},
    killOrphans: async () => {},
    cleanExit: () => {},
    reload: async () => {},
    restartMac: async () => {},
  };
}

test('Chrome parte senza aspettare il primo giro delle fonti dati (es. rete assente)', async () => {
  const { root, configDir } = makeRoot(ON, [{ type: 'lenta', enabled: true, intervalSeconds: 60, staleAfterMinutes: 5 }]);
  const launched = [];
  let polls = 0;
  const app = createApp({
    configDir, dataDir: join(root, 'data'), rootDir: repo, port: 0, log: quiet,
    // Una fonte che non risponde mai.
    sourceFactory: () => ({ name: 'lenta', poll: () => { polls += 1; return new Promise(() => {}); } }),
    supervisorOptions: fakeChrome(launched),
  });
  try {
    const started = await Promise.race([app.start(), new Promise((r) => setTimeout(() => r('bloccato'), 1000))]);
    assert.notEqual(started, 'bloccato');
    assert.equal(polls, 1);
    assert.equal(launched.length, 1);
  } finally {
    await app.stop();
    rmSync(root, { recursive: true, force: true });
  }
});

test('stop durante start: il supervisore non viene creato dopo', async () => {
  const { root, configDir } = makeRoot(ON);
  const launched = [];
  const app = createApp({
    configDir, dataDir: join(root, 'data'), rootDir: repo, port: 0, log: quiet,
    supervisorOptions: fakeChrome(launched),
  });
  try {
    const starting = app.start();
    await app.stop();
    await starting; // finisce senza errori
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(launched.length, 0);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
