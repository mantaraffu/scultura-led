import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOpera } from '../server/opera.js';
import { createManualState } from '../server/manual.js';
import { resolveSchedule } from '../server/scheduler/schedule.js';

const quiet = { info() {}, warn() {} };
const schedule = resolveSchedule({
  timezone: 'UTC',
  programs: { N: [{ from: '00:00', brightness: 1 }, { from: '12:00', brightness: 0.5 }, { from: '22:00', brightness: 0.25 }] },
  default: 'N',
});
const T = (hhmm) => Date.parse(`2026-01-01T${hhmm}:00Z`);

function setup({ apply, log = quiet, tickMs } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'opera-'));
  const t = { v: T('11:00') };
  const applied = [];
  const manual = createManualState({ file: join(dir, 'manual.json'), now: () => t.v });
  const opera = createOpera({
    schedule, manual, now: () => t.v, log, tickMs,
    apply: apply ?? (async (e) => { applied.push(e.blackout ? 'spenta' : e.brightness); return { applied: true }; }),
  });
  return { t, applied, opera, manual, done: () => { opera.stop(); rmSync(dir, { recursive: true, force: true }); } };
}

test('programma: applica subito, poi solo quando cambia; stato con "fino a quando" e "poi"', async () => {
  const s = setup();
  try {
    assert.deepEqual(await s.opera.applyNow(), { changed: true, applied: true });
    assert.deepEqual(await s.opera.applyNow(), { changed: false, applied: true });
    s.t.v = T('12:00');
    await s.opera.applyNow();
    assert.deepEqual(s.applied, [1, 0.5]);
    assert.deepEqual(s.opera.status(), {
      on: true, brightness: 0.5, origin: 'program', program: 'N', from: '12:00',
      until: '2026-01-01T22:00:00.000Z', next: { program: 'N', brightness: 0.25, blackout: false },
      manual: { off: null, brightness: null }, since: '2026-01-01T12:00:00.000Z',
    });
  } finally {
    s.done();
  }
});

test('opera spenta a mano: vince sugli orari e resta ai cambi; riaccesa torna agli orari', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setOff(true);
    const st = s.opera.status();
    assert.equal(st.on, false);
    assert.equal(st.origin, 'manual-off');
    assert.equal(st.until, null);
    assert.equal(st.manual.off, '2026-01-01T11:00:00.000Z');
    s.t.v = T('12:30');
    await s.opera.applyNow();
    assert.deepEqual(s.applied, [1, 'spenta']);
    await s.opera.setOff(false);
    assert.deepEqual(s.applied, [1, 'spenta', 0.5]);
    assert.equal(s.opera.status().origin, 'program');
  } finally {
    s.done();
  }
});

test('luminosità a mano: fino al prossimo cambio previsto, poi gli orari', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setBrightness(0.8);
    const st = s.opera.status();
    assert.equal(st.origin, 'manual-brightness');
    assert.equal(st.brightness, 0.8);
    assert.equal(st.until, '2026-01-01T12:00:00.000Z');
    assert.deepEqual(st.next, { program: 'N', brightness: 0.5, blackout: false });
    assert.deepEqual(st.manual.brightness, { value: 0.8, until: '2026-01-01T12:00:00.000Z' });
    s.t.v = T('12:00');
    await s.opera.applyNow();
    assert.deepEqual(s.applied, [1, 0.8, 0.5]);
    assert.equal(s.manual.get().brightness, null);
  } finally {
    s.done();
  }
});

test('riaccendendo resta la luminosità a mano ancora valida; null torna agli orari', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setBrightness(0.8);
    await s.opera.setOff(true);
    await s.opera.setOff(false);
    assert.equal(s.applied.at(-1), 0.8);
    await s.opera.setBrightness(null);
    assert.equal(s.applied.at(-1), 1);
    assert.equal(s.opera.status().origin, 'program');
  } finally {
    s.done();
  }
});

test('i comandi applicano sempre, anche se lo stato non cambia', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setOff(false);
    assert.deepEqual(s.applied, [1, 1]);
  } finally {
    s.done();
  }
});

test('apply che fallisce: avviso e nuovo tentativo al controllo successivo', async () => {
  const warnings = [];
  let fail = true;
  const s = setup({ apply: async () => { if (fail) throw new Error('giù'); }, log: { info() {}, warn: (m) => warnings.push(m) } });
  try {
    assert.deepEqual(await s.opera.applyNow(), { changed: false, applied: false });
    assert.match(warnings.join(), /giù/);
    fail = false;
    assert.equal((await s.opera.applyNow()).changed, true);
  } finally {
    s.done();
  }
});

test('setSchedule: i nuovi orari valgono subito', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setSchedule(resolveSchedule({ timezone: 'UTC', programs: { M: [{ from: '00:00', brightness: 0.3 }] }, default: 'M' }));
    assert.equal(s.applied.at(-1), 0.3);
    assert.equal(s.opera.schedule().default, 'M');
  } finally {
    s.done();
  }
});

test('start controlla ogni tickMs; stop ferma', async () => {
  const s = setup({ tickMs: 20 });
  try {
    s.t.v = T('11:59');
    await s.opera.applyNow();
    s.opera.start();
    s.t.v = T('12:01');
    const end = Date.now() + 2000;
    while (s.applied.length < 2 && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    s.opera.stop();
    s.t.v = T('23:00');
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(s.applied, [1, 0.5]);
  } finally {
    s.done();
  }
});

test('setSchedule: la luminosità a mano resta fino al prossimo cambio dei nuovi orari', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setBrightness(0.8); // fino alle 12:00 con gli orari vecchi
    const since = s.manual.get().brightness.since;
    await s.opera.setSchedule(resolveSchedule({
      timezone: 'UTC', programs: { M: [{ from: '00:00', brightness: 1 }, { from: '18:00', brightness: 0.4 }] }, default: 'M',
    }));
    const st = s.opera.status();
    assert.equal(st.origin, 'manual-brightness');
    assert.equal(st.until, '2026-01-01T18:00:00.000Z');
    assert.deepEqual(s.manual.get().brightness, { value: 0.8, since, until: '2026-01-01T18:00:00.000Z' });
    s.t.v = T('12:30');
    await s.opera.applyNow();
    assert.equal(s.opera.status().brightness, 0.8);
    await s.opera.setSchedule(resolveSchedule({ timezone: 'UTC', programs: { F: [{ from: '00:00', brightness: 0.5 }] }, default: 'F' }));
    assert.equal(s.opera.status().until, '2026-01-02T00:00:00.000Z'); // prossimo cambio previsto: l'inizio del giorno dopo
    assert.equal(s.opera.status().brightness, 0.8);
  } finally {
    s.done();
  }
});
