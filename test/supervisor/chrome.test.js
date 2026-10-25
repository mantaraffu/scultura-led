import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromeArgs, markCleanExit, stopChrome, killProfile, CHROME } from '../../server/supervisor/chrome.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const exited = (child) => new Promise((r) => (child.exitCode !== null || child.signalCode !== null ? r() : child.once('exit', r)));

test('chromeArgs: flag della spec, profilo, porta di debug, kiosk, indirizzo in fondo', () => {
  const args = chromeArgs({ url: 'http://127.0.0.1:8080/renderer/', profileDir: '/p', debugPort: 9222 });
  for (const flag of [
    '--kiosk', '--force-device-scale-factor=1', '--noerrdialogs', '--disable-session-crashed-bubble',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding',
    '--user-data-dir=/p', '--remote-debugging-port=9222', '--no-first-run',
  ]) assert.ok(args.includes(flag), flag);
  assert.equal(args.at(-1), 'http://127.0.0.1:8080/renderer/');
  const windowed = chromeArgs({ url: 'u', profileDir: '/p', debugPort: 1, kiosk: false });
  assert.equal(windowed.includes('--kiosk'), false);
  assert.ok(windowed.includes('--window-size=640,1000'));
  assert.match(CHROME, /Google Chrome$/);
});

test('markCleanExit: ultima uscita segnata come regolare, il resto resta', () => {
  const dir = mkdtempSync(join(tmpdir(), 'profilo-'));
  try {
    mkdirSync(join(dir, 'Default'));
    const file = join(dir, 'Default', 'Preferences');
    writeFileSync(file, JSON.stringify({ profile: { exit_type: 'Crashed', name: 'x' }, other: 1 }));
    assert.equal(markCleanExit(dir), true);
    const prefs = JSON.parse(readFileSync(file, 'utf8'));
    assert.deepEqual(prefs, { profile: { exit_type: 'Normal', exited_cleanly: true, name: 'x' }, other: 1 });
    assert.equal(markCleanExit(join(dir, 'manca')), false);
    writeFileSync(file, '{rotto');
    assert.equal(markCleanExit(dir), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stopChrome: SIGTERM; SIGKILL se il processo non esce; null e processi già usciti vanno bene', async () => {
  const polite = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)']);
  await wait(100);
  await stopChrome(polite);
  assert.equal(polite.signalCode, 'SIGTERM');

  const stubborn = spawn(process.execPath, ['-e', 'process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)']);
  await wait(300);
  await stopChrome(stubborn, { graceMs: 200 });
  assert.equal(stubborn.signalCode, 'SIGKILL');

  await stopChrome(null);
  await stopChrome(stubborn);
});

test('killProfile chiude i processi con quel profilo, solo quelli', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kill-'));
  const profile = join(dir, 'chrome profilo+1');
  const target = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', `--user-data-dir=${profile}`]);
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)', '--', `--user-data-dir=${profile}-altro`]);
  try {
    await wait(200);
    assert.equal(await killProfile(profile), true);
    await exited(target);
    await wait(100);
    assert.equal(other.exitCode, null);
    assert.equal(other.signalCode, null);
    assert.equal(await killProfile(profile), false);
  } finally {
    target.kill('SIGKILL');
    other.kill('SIGKILL');
    rmSync(dir, { recursive: true, force: true });
  }
});

test('stopChrome: se dopo SIGKILL non arriva l\'uscita, si risolve comunque', async () => {
  const deaf = new EventEmitter();
  deaf.exitCode = null;
  deaf.signalCode = null;
  const signals = [];
  deaf.kill = (s) => { signals.push(s); };
  const t0 = Date.now();
  await stopChrome(deaf, { graceMs: 30, killWaitMs: 30 });
  assert.deepEqual(signals, ['SIGTERM', 'SIGKILL']);
  assert.ok(Date.now() - t0 < 1000);
});
