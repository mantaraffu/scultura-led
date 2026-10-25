import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, copyFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/app.js';

const repo = fileURLToPath(new URL('..', import.meta.url));
const quiet = { info() {}, warn() {}, error() {} };

async function until(fn, ms) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('tempo scaduto');
    await new Promise((r) => setTimeout(r, 50));
  }
}

// Su tutte le interfacce, come il server: così la porta risulta davvero occupata anche su macOS.
const listen = (server) => new Promise((r) => server.listen(0, () => r(server.address().port)));

async function freePort() {
  const s = createServer();
  const port = await listen(s);
  await new Promise((r) => s.close(r));
  return port;
}

// Come npm run dev: simulatore, finto VX400 (assente), supervisore spento. Mai WiData.
function run(tmp, port) {
  const child = spawn(process.execPath, ['server/main.js'], {
    cwd: repo,
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(port),
      SCULTURA_SOURCES: 'sources.dev.json',
      SCULTURA_VX400: 'vx400.dev.json',
      SCULTURA_SUPERVISOR: 'supervisor.dev.json',
      SCULTURA_DATA: join(tmp, 'data'),
      SCULTURA_LOGS: join(tmp, 'logs'),
    },
  });
  const exit = new Promise((r) => child.on('exit', (code) => r(code)));
  return { child, exit };
}

const logText = (tmp) => readdirSync(join(tmp, 'logs')).map((f) => readFileSync(join(tmp, 'logs', f), 'utf8')).join('');

test('si avvia, scrive il log su file, mostra gli eventi e si ferma con SIGTERM', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'main-'));
  const port = await freePort();
  const { child, exit } = run(tmp, port);
  try {
    const status = await until(async () => {
      try {
        return await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
      } catch {
        return null;
      }
    }, 10000);
    assert.ok(status.events.some((e) => /in ascolto sulla porta/.test(e.message)));
    child.kill('SIGTERM');
    assert.equal(await exit, 0);
    assert.match(logText(tmp), /INFO Arresto \(SIGTERM\)/);
  } finally {
    child.kill('SIGKILL');
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('porta occupata: errore nel log e uscita con codice 1', async () => {
  const tmp = mkdtempSync(join(tmpdir(), 'main-'));
  const blocker = createServer();
  const port = await listen(blocker);
  const { child, exit } = run(tmp, port);
  try {
    assert.equal(await exit, 1);
    assert.match(logText(tmp), /ERROR Avvio non riuscito: .*EADDRINUSE/);
  } finally {
    child.kill('SIGKILL');
    await new Promise((r) => blocker.close(r));
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('createApp: porta occupata → start() rifiuta, il processo resta vivo', async () => {
  const root = mkdtempSync(join(tmpdir(), 'app-port-'));
  const configDir = join(root, 'config');
  mkdirSync(configDir);
  copyFileSync(join(repo, 'config', 'metrics.json'), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources: [] }));
  const blocker = createServer();
  const port = await listen(blocker);
  const app = createApp({ configDir, dataDir: join(root, 'data'), rootDir: repo, port, log: quiet });
  try {
    await assert.rejects(app.start(), /EADDRINUSE/);
  } finally {
    await app.stop();
    await new Promise((r) => blocker.close(r));
    rmSync(root, { recursive: true, force: true });
  }
});
