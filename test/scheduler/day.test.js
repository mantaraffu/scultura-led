import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDayScheduler } from '../../server/scheduler/day.js';
import { resolveSchedule } from '../../server/scheduler/schedule.js';

const quiet = { info() {}, warn() {} };
const schedule = resolveSchedule({
  timezone: 'UTC',
  bands: [{ from: '00:00', brightness: 1 }, { from: '12:00', brightness: 0.5 }, { from: '22:00', blackout: true }],
});

async function until(fn, ms = 2000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('tempo scaduto');
    await new Promise((r) => setTimeout(r, 10));
  }
}

test('applica subito la fascia corrente, poi solo quando cambia', async () => {
  let t = Date.parse('2026-01-01T11:00:00Z');
  const applied = [];
  const day = createDayScheduler({ schedule, apply: async (s) => applied.push(s), now: () => t, log: quiet });
  assert.deepEqual(day.status(), { since: null });
  assert.equal(await day.applyNow(), true);
  assert.equal(await day.applyNow(), false);
  t = Date.parse('2026-01-01T12:00:00Z');
  assert.equal(await day.applyNow(), true);
  t = Date.parse('2026-01-01T22:30:00Z');
  assert.equal(await day.applyNow(), true);
  assert.deepEqual(applied, [
    { program: 'Normale', change: 0, from: '00:00', brightness: 1, blackout: false },
    { program: 'Normale', change: 1, from: '12:00', brightness: 0.5, blackout: false },
    { program: 'Normale', change: 2, from: '22:00', brightness: null, blackout: true },
  ]);
  assert.deepEqual(day.status(), { program: 'Normale', change: 2, from: '22:00', brightness: null, blackout: true, since: new Date(t).toISOString() });
});

test('apply che fallisce: avviso e nuovo tentativo al controllo successivo', async () => {
  const warnings = [];
  let fail = true;
  const day = createDayScheduler({
    schedule,
    apply: async () => { if (fail) throw new Error('giù'); },
    now: () => Date.parse('2026-01-01T11:00:00Z'),
    log: { info() {}, warn: (m) => warnings.push(m) },
  });
  assert.equal(await day.applyNow(), false);
  assert.match(warnings.join(), /giù/);
  fail = false;
  assert.equal(await day.applyNow(), true);
});

test('start controlla ogni tickMs; stop ferma', async () => {
  let t = Date.parse('2026-01-01T11:59:00Z');
  const applied = [];
  const day = createDayScheduler({ schedule, apply: async (s) => applied.push(s.brightness), now: () => t, tickMs: 20, log: quiet });
  await day.applyNow();
  day.start();
  t = Date.parse('2026-01-01T12:01:00Z');
  await until(() => applied.length === 2);
  day.stop();
  t = Date.parse('2026-01-01T23:00:00Z');
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(applied, [1, 0.5]);
});
