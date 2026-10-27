import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSimulator } from '#sim';
import { normalize } from '#shared/aggregate.js';
import { createSim, createClock, SENSORS, STEP_MS, MANUAL_AGE_MINUTES } from '../../kit/sim.js';

const metrics = {
  temperature: { unit: '°C', min: -5, max: 40, label: 'Temperatura' },
  pm10: { unit: 'µg/m³', min: 0, max: 100, label: 'PM10' },
};
const fixed = Date.parse('2026-10-27T10:00:00Z');

function lcg(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

test('sim: stessa uscita del simulatore del server a parità di ora e random', async () => {
  const random = lcg(42);
  const sim = await createSim({ metrics, clock: createClock({ now: () => fixed }), random });
  const history = sim.data.get('temperature').history;
  const first = history.reduce((min, r) => (r.ts < min.ts ? r : min), history[0]);
  const expected = lcg(42);
  const source = createSimulator({ metrics, sensors: SENSORS, random: expected, now: () => fixed - 24 * 60 * 60 * 1000 });
  const readings = await source.poll();
  const want = readings.find((r) => r.metric === 'temperature' && r.sensor === SENSORS[0] && r.ts === new Date(fixed - 24 * 60 * 60 * 1000).toISOString());
  assert.ok(want, 'lettura attesa presente');
  assert.equal(first.value, want.value);
  assert.equal(new Date(first.ts).toISOString(), want.ts);
});

test('sim: riempie 24 ore e lista tutte le grandezze', async () => {
  const sim = await createSim({ metrics, clock: createClock({ now: () => fixed }), random: lcg(2) });
  assert.ok(sim.data.get('temperature').history.length >= 280);
  assert.deepEqual(sim.data.list(), ['pm10', 'temperature']);
  assert.equal(sim.data.get('sconosciuta'), null);
});

test('sim: ritocchi a mano su copie, norm ricalcolato, vecchio e mancante', async () => {
  const sim = await createSim({ metrics, clock: createClock({ now: () => fixed }), random: lcg(3) });
  const before = sim.data.get('temperature');
  sim.setOverride('temperature', { value: 30 });
  const after = sim.data.get('temperature');
  assert.equal(after.value, 30);
  assert.equal(after.norm, normalize(30, metrics.temperature));
  assert.equal(before.value === 30, false, 'la lettura precedente non è cambiata');
  const len = after.history.length;
  after.history.push({ ts: 0, value: 0, sensor: 'x' });
  assert.equal(sim.data.get('temperature').history.length, len, 'ogni lettura è una copia');

  sim.setOverride('temperature', { stale: true });
  const stale = sim.data.get('temperature');
  assert.equal(stale.stale, true);
  assert.equal(stale.ageMinutes, MANUAL_AGE_MINUTES);
  assert.equal(stale.value, 30, 'il valore ritoccato resta');

  sim.setOverride('pm10', { missing: true });
  assert.equal(sim.data.get('pm10'), null);
  sim.clearOverride('pm10');
  assert.ok(sim.data.get('pm10'));
  sim.clearOverride('temperature');
  assert.equal(sim.data.get('temperature').value, before.value);
  assert.throws(() => sim.setOverride('sconosciuta', { value: 1 }), /grandezza sconosciuta/);
});

test('sim: velocità ×60 fa avanzare i dati di un\'ora in un minuto reale', async () => {
  let real = fixed;
  const clock = createClock({ now: () => real, speed: 60 });
  const sim = await createSim({ metrics, clock, random: lcg(4) });
  const latest = () => Math.max(...sim.data.get('temperature').history.map((r) => r.ts));
  const before = latest();
  real += 60 * 1000;
  await sim.tick();
  const after = latest();
  assert.ok(after - before >= 59 * 60 * 1000, `ultima lettura: ${before} -> ${after}`);

  clock.pause();
  real += 60 * 1000;
  await sim.tick();
  assert.equal(latest(), after, 'in pausa non arrivano letture');
});

test('sim: il passo dei dati resta 10 minuti', async () => {
  const sim = await createSim({ metrics, clock: createClock({ now: () => fixed }), random: lcg(5) });
  const h = sim.data.get('temperature').history;
  const first = h[0].ts;
  const second = h.find((r) => r.ts > first).ts;
  assert.equal(second - first, STEP_MS);
});
