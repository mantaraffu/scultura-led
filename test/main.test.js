import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, writeFileSync, copyFileSync, rmSync, existsSync, realpathSync, chmodSync } from 'node:fs';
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
// Il supervisore si legge da un file temporaneo (percorso assoluto), non da config/supervisor.dev.json.
function run(tmp, port, { supervisor = { enabled: false }, cwd = repo, env = {} } = {}) {
  const supervisorFile = join(tmp, 'supervisor-test.json');
  writeFileSync(supervisorFile, JSON.stringify(supervisor));
  const child = spawn(process.execPath, [join(repo, 'server', 'main.js')], {
    cwd,
    stdio: 'ignore',
    env: {
      ...process.env,
      PORT: String(port),
      SCULTURA_SOURCES: 'sources.dev.json',
      SCULTURA_VX400: 'vx400.dev.json',
      SCULTURA_SUPERVISOR: supervisorFile,
      SCULTURA_DATA: join(tmp, 'data'),
      SCULTURA_LOGS: join(tmp, 'logs'),
      ...env,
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

test('SCULTURA_DATA e SCULTURA_LOGS relativi diventano assoluti: profilo di Chrome con percorso assoluto', async () => {
  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'main-')));
  const port = await freePort();
  const debugPort = await freePort();
  // Finto Chrome: annota pid e argomenti, poi aspetta (lo chiude il supervisore allo stop).
  const fake = join(tmp, 'finto-chrome.sh');
  writeFileSync(fake, `#!/bin/sh\necho $$ > "${tmp}/pid.txt"\necho "$@" > "${tmp}/args.txt"\nexec sleep 30\n`);
  chmodSync(fake, 0o755);
  const { child, exit } = run(tmp, port, {
    cwd: tmp,
    supervisor: { enabled: true, kiosk: false, debugPort, reboot: false, chrome: fake },
    env: { SCULTURA_DATA: 'data', SCULTURA_LOGS: 'logs' },
  });
  try {
    const args = await until(() => (existsSync(join(tmp, 'args.txt')) ? readFileSync(join(tmp, 'args.txt'), 'utf8') : null), 10000);
    assert.ok(args.includes(`--user-data-dir=${join(tmp, 'data', 'chrome-profile')} `), args);
    child.kill('SIGTERM');
    assert.equal(await exit, 0);
    assert.match(logText(tmp), /INFO Arresto \(SIGTERM\)/);
  } finally {
    child.kill('SIGKILL');
    try {
      process.kill(Number(readFileSync(join(tmp, 'pid.txt'), 'utf8')), 'SIGKILL');
    } catch { /* già chiuso */ }
    rmSync(tmp, { recursive: true, force: true });
  }
});
