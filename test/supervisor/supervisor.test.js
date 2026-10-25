import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSupervisor, resolveSupervisorConfig } from '../../server/supervisor/supervisor.js';
import { CHROME } from '../../server/supervisor/chrome.js';

const S = 1000;
const NOON = Date.parse('2026-10-25T12:00:00Z');
const good = { fps: 60, frameErrors: { count: 0 }, scene: 'a.js' };
const settle = async () => {
  for (let i = 0; i < 10; i++) await new Promise((r) => setImmediate(r));
};

function setup(options = {}, start = NOON) {
  const dir = options.dir ?? mkdtempSync(join(tmpdir(), 'sup-'));
  const calls = [];
  const children = [];
  const logs = [];
  const timers = []; // attese tra i riavvii dopo un crash: si eseguono a mano
  let t = start;
  const sup = createSupervisor({
    url: 'http://127.0.0.1:8080/renderer/',
    profileDir: join(dir, 'profilo'),
    stateFile: join(dir, 'supervisor.json'),
    debugPort: 9555,
    timezone: 'UTC',
    restartChromeAt: '04:00',
    tickMs: 3600 * S, // nei test i tick si chiamano a mano
    launch: ({ binary, args }) => {
      const c = new EventEmitter();
      c.pid = 100 + children.length;
      children.push({ c, binary, args });
      calls.push('launch');
      return c;
    },
    // Come stopChrome vero: il processo chiuso emette 'exit'.
    close: async (c) => {
      calls.push(c ? `close ${c.pid}` : 'close -');
      c?.emit('exit', null, 'SIGTERM');
    },
    killOrphans: async () => { calls.push('killOrphans'); },
    cleanExit: () => { calls.push('cleanExit'); },
    reload: async () => { calls.push('reload'); },
    restartMac: async () => { calls.push('reboot'); },
    now: () => t,
    setTimer: (fn, ms) => {
      const timer = { fn, ms, cleared: false };
      timers.push(timer);
      return timer;
    },
    clearTimer: (timer) => { if (timer) timer.cleared = true; },
    log: { info: (m) => logs.push(m), warn: (m) => logs.push(m), error: (m) => logs.push(m) },
    ...options,
  });
  return {
    sup, calls, children, logs, dir, timers,
    launches: () => calls.filter((c) => c === 'launch').length,
    async tickAt(ms, beat = null) {
      t = ms;
      if (beat) sup.beat(beat);
      sup.tick();
      await settle();
    },
    async runTimers() {
      for (const timer of timers.splice(0)) if (!timer.cleared) timer.fn();
      await settle();
    },
    // Chrome esce da solo; poi passa l'attesa prima del riavvio.
    async crash(ms) {
      t = ms;
      children.at(-1).c.emit('exit', 1, null);
      await settle();
      await this.runTimers();
    },
    async done() {
      await sup.stop();
      if (!options.dir) rmSync(dir, { recursive: true, force: true });
    },
  };
}

test('avvio: chiude Chrome orfani, segna uscita regolare, avvia con flag e indirizzo', async () => {
  const h = setup();
  try {
    await h.sup.start();
    assert.deepEqual(h.calls, ['killOrphans', 'cleanExit', 'launch']);
    const { binary, args } = h.children[0];
    assert.equal(binary, CHROME);
    assert.ok(args.includes('--kiosk'));
    assert.ok(args.includes('--remote-debugging-port=9555'));
    assert.match(args.at(-1), /^http:\/\/127\.0\.0\.1:8080\/renderer\/\?token=[0-9a-f]{32}$/);
    const s = h.sup.status();
    assert.equal(s.enabled, true);
    assert.equal(s.running, true);
    assert.equal(s.pid, 100);
    assert.equal(s.startedAt, new Date(NOON).toISOString());
    assert.equal(s.lastAction, null);
  } finally {
    await h.done();
  }
});

test('heartbeat sani: nessuna azione', async () => {
  const h = setup();
  try {
    await h.sup.start();
    for (let k = 1; k <= 120; k++) {
      h.sup.beat(good);
      await h.tickAt(NOON + k * S);
    }
    assert.deepEqual(h.calls, ['killOrphans', 'cleanExit', 'launch']);
  } finally {
    await h.done();
  }
});

test('nessun heartbeat: ricarica, poi riavvio di Chrome', async () => {
  const h = setup();
  try {
    await h.sup.start();
    await h.tickAt(NOON + 30 * S);
    assert.equal(h.calls.at(-1), 'reload');
    await h.tickAt(NOON + 45 * S);
    assert.deepEqual(h.calls.slice(-4), ['close 100', 'killOrphans', 'cleanExit', 'launch']);
    assert.equal(h.sup.status().lastAction.action, 'restart');
    assert.equal(h.sup.status().pid, 101);
  } finally {
    await h.done();
  }
});

test('Chrome esce da solo: riavvio dopo l\'attesa; dopo stop nessun riavvio', async () => {
  const h = setup();
  await h.sup.start();
  await h.crash(NOON + S);
  assert.equal(h.launches(), 2);
  assert.match(h.logs.join('\n'), /Chrome è uscito/);
  const last = h.children.at(-1).c;
  await h.done();
  last.emit('exit', 0, null);
  await settle();
  assert.equal(h.launches(), 2);
});

test('4 uscite in 10 minuti: riavvio del Mac e ora salvata; entro un\'ora solo Chrome, anche dopo il riavvio', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'sup-'));
  try {
    const h = setup({ dir });
    await h.sup.start();
    for (let k = 1; k <= 4; k++) await h.crash(NOON + k * S);
    assert.equal(h.calls.filter((c) => c === 'reboot').length, 1);
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'supervisor.json'), 'utf8')), { lastReboot: NOON + 4 * S });
    assert.equal(h.sup.status().lastReboot, new Date(NOON + 4 * S).toISOString());
    await h.sup.stop();

    // Il Mac è ripartito: il nuovo supervisore rilegge l'ora dell'ultimo riavvio.
    const again = setup({ dir }, NOON + 10 * 60 * S);
    await again.sup.start();
    for (let k = 1; k <= 4; k++) await again.crash(NOON + 10 * 60 * S + k * S);
    assert.equal(again.calls.includes('reboot'), false);
    assert.equal(again.launches(), 5);
    await again.sup.stop();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('riavvio del Mac disattivato o fallito: si riavvia Chrome', async () => {
  const off = setup({ reboot: false });
  try {
    await off.sup.start();
    for (let k = 1; k <= 4; k++) await off.crash(NOON + k * S);
    assert.equal(off.calls.includes('reboot'), false);
    assert.equal(off.launches(), 5);
    assert.match(off.logs.join('\n'), /riavvio del Mac disattivato/);
  } finally {
    await off.done();
  }
  const failing = setup({ restartMac: async () => { throw new Error('sudo: password richiesta'); } });
  try {
    await failing.sup.start();
    for (let k = 1; k <= 4; k++) await failing.crash(NOON + k * S);
    assert.equal(failing.launches(), 5);
    assert.match(failing.logs.join('\n'), /Riavvio del Mac non riuscito: sudo: password richiesta/);
  } finally {
    await failing.done();
  }
});

test('riavvio notturno alle 04:00, una volta per notte; non subito se il server parte alle 04:02', async () => {
  const h = setup({}, Date.parse('2026-10-25T03:59:00Z'));
  try {
    await h.sup.start();
    // Heartbeat sani a ogni tick: conta solo il riavvio notturno, non il watchdog.
    await h.tickAt(Date.parse('2026-10-25T04:00:30Z'), good);
    assert.equal(h.launches(), 2);
    assert.equal(h.sup.status().lastAction.reason, 'riavvio notturno');
    await h.tickAt(Date.parse('2026-10-25T04:01:30Z'), good);
    await h.tickAt(Date.parse('2026-10-25T04:03:00Z'), good);
    assert.equal(h.launches(), 2);
    await h.tickAt(Date.parse('2026-10-26T04:00:10Z'), good);
    assert.equal(h.launches(), 3);
  } finally {
    await h.done();
  }
  const late = setup({}, Date.parse('2026-10-25T04:02:00Z'));
  try {
    await late.sup.start();
    await late.tickAt(Date.parse('2026-10-25T04:02:30Z'));
    assert.equal(late.launches(), 1);
  } finally {
    await late.done();
  }
});

test('stop chiude Chrome', async () => {
  const h = setup();
  await h.sup.start();
  await h.done();
  assert.equal(h.calls.at(-1), 'close 100');
  assert.equal(h.sup.status().running, false);
});

test('resolveSupervisorConfig: predefiniti ed errori', () => {
  assert.deepEqual(resolveSupervisorConfig({}), { enabled: false, kiosk: true, debugPort: 9222, reboot: true, chrome: CHROME });
  assert.throws(() => resolveSupervisorConfig({ enabled: 'si' }), /enabled/);
  assert.throws(() => resolveSupervisorConfig({ debugPort: 80 }), /debugPort/);
  assert.throws(() => resolveSupervisorConfig({ chrome: '' }), /chrome/);
});

test('dopo un crash l\'attesa prima del riavvio raddoppia (2 s, 4 s, ...) e nel frattempo nessun altro riavvio', async () => {
  const h = setup({ reboot: false });
  try {
    await h.sup.start();
    const delays = [];
    for (let k = 1; k <= 3; k++) {
      h.children.at(-1).c.emit('exit', 1, null);
      await settle();
      assert.equal(h.launches(), k); // ancora in attesa
      assert.equal(h.sup.status().running, false);
      // Durante l'attesa il watchdog e il riavvio notturno non intervengono.
      await h.tickAt(NOON + k * 60 * S);
      assert.equal(h.launches(), k);
      delays.push(h.timers.at(-1).ms);
      await h.runTimers();
      assert.equal(h.launches(), k + 1);
    }
    assert.deepEqual(delays, [2000, 4000, 8000]);
  } finally {
    await h.done();
  }
});

test('attesa massima 60 s; stop durante l\'attesa annulla il riavvio', async () => {
  const h = setup({ watchdog: { maxRestarts: 100 } });
  await h.sup.start();
  for (let k = 1; k <= 7; k++) await h.crash(NOON + k * S);
  h.children.at(-1).c.emit('exit', 1, null);
  await settle();
  assert.equal(h.timers.at(-1).ms, 60000);
  const launches = h.launches();
  await h.done();
  assert.equal(h.timers.at(-1).cleared, true);
  await h.runTimers();
  assert.equal(h.launches(), launches);
});

test('restart: busy torna false anche se close lancia', async () => {
  let fail = true;
  const h = setup({
    close: async (c) => {
      h.calls.push('close');
      if (fail) throw new Error('chiusura rotta');
      c?.emit('exit', null, 'SIGTERM');
    },
  });
  try {
    await h.sup.start();
    await h.tickAt(NOON + 30 * S);
    await h.tickAt(NOON + 45 * S); // riavvio: close lancia
    assert.match(h.logs.join('\n'), /Riavvio di Chrome non riuscito: chiusura rotta/);
    fail = false;
    await h.tickAt(NOON + 75 * S);
    await h.tickAt(NOON + 90 * S); // il riavvio successivo non è bloccato
    assert.equal(h.launches(), 2);
  } finally {
    await h.done();
  }
});

test('spawn fallito (errore senza uscita): Chrome risulta fermo e si logga', async () => {
  const h = setup();
  try {
    await h.sup.start();
    h.children[0].c.emit('error', new Error('spawn ENOENT'));
    assert.equal(h.sup.status().running, false);
    assert.equal(h.sup.status().pid, null);
    assert.match(h.logs.join('\n'), /spawn ENOENT/);
  } finally {
    await h.done();
  }
});

test('stop durante killOrphans lento: Chrome non viene lanciato', async () => {
  let release;
  const h = setup({
    killOrphans: () => new Promise((r) => { release = r; }),
  });
  try {
    const starting = h.sup.start();
    await settle();
    await h.sup.stop();
    release();
    await starting;
    assert.equal(h.launches(), 0);
    assert.equal(h.sup.status().running, false);
  } finally {
    await h.done();
  }
});

test('restartsRecent conta solo le escalation, non il riavvio notturno', async () => {
  const h = setup({}, Date.parse('2026-10-25T03:55:00Z'));
  const at = (s) => Date.parse(`2026-10-25T${s}Z`);
  try {
    await h.sup.start();
    await h.tickAt(at('03:55:30'));
    await h.tickAt(at('03:55:45')); // escalation: riavvio di Chrome
    assert.equal(h.launches(), 2);
    assert.equal(h.sup.status().restartsRecent, 1);
    await h.tickAt(at('04:00:30'), good); // riavvio notturno
    assert.equal(h.launches(), 3);
    assert.equal(h.sup.status().lastAction.reason, 'riavvio notturno');
    assert.equal(h.sup.status().restartsRecent, 1);
    await h.tickAt(at('04:01:00'));
    await h.tickAt(at('04:01:15')); // seconda escalation
    assert.equal(h.launches(), 4);
    assert.equal(h.sup.status().restartsRecent, 2);
    assert.equal(h.calls.includes('reboot'), false);
  } finally {
    await h.done();
  }
});

test('file di stato rotto o lastReboot non numerico: nessun errore, lastReboot null', async () => {
  for (const content of ['{rotto', JSON.stringify({ lastReboot: 'ieri' }), 'null']) {
    const dir = mkdtempSync(join(tmpdir(), 'sup-'));
    try {
      writeFileSync(join(dir, 'supervisor.json'), content);
      const h = setup({ dir });
      await h.sup.start();
      assert.equal(h.sup.status().lastReboot, null);
      await h.sup.stop();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('ogni avvio di Chrome ha un codice nuovo nell\'indirizzo; token() è quello in vigore', async () => {
  const h = setup();
  try {
    assert.equal(h.sup.token(), null);
    await h.sup.start();
    const first = new URL(h.children[0].args.at(-1));
    assert.equal(`${first.origin}${first.pathname}`, 'http://127.0.0.1:8080/renderer/');
    assert.match(first.searchParams.get('token'), /^[0-9a-f]{32}$/);
    assert.equal(h.sup.token(), first.searchParams.get('token'));
    await h.crash(NOON + 60 * S);
    const second = new URL(h.children[1].args.at(-1)).searchParams.get('token');
    assert.notEqual(second, first.searchParams.get('token'));
    assert.equal(h.sup.token(), second);
  } finally {
    await h.done();
  }
  assert.equal(h.sup.token(), null);
});
