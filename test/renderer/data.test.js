import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createData } from '../../renderer/data.js';

const T0 = Date.parse('2026-10-24T10:00:00.000Z');
const iso = (ms) => new Date(ms).toISOString();
const metrics = { temperature: { unit: '°C', min: -5, max: 40 }, co2: { unit: 'ppm', min: 400, max: 1500 } };
const r = (sensor, value, ts, metric = 'temperature') => ({ source: 'sim', sensor, metric, value, ts: iso(ts), trend: null });

function setup(readings = []) {
  let t = T0;
  const data = createData({ now: () => t });
  data.load({ type: 'snapshot', metrics, staleAfterMinutes: { sim: 5 }, readings });
  return { data, advance: (ms) => { t += ms; } };
}

test('media tra i sensori, sensore singolo, unità e norm', () => {
  const { data } = setup([r('A', 10, T0 - 60_000), r('B', 20, T0 - 60_000)]);
  const all = data.get('temperature');
  assert.equal(all.value, 15);
  assert.equal(all.unit, '°C');
  assert.equal(all.norm, 20 / 45);
  assert.equal(all.stale, false);
  assert.equal(all.history.length, 2);
  assert.equal(data.get('temperature', 'A').value, 10);
});

test('null per grandezze sconosciute o senza letture', () => {
  const { data } = setup([r('A', 10, T0)]);
  assert.equal(data.get('pm10'), null);
  assert.equal(data.get('co2'), null);
  assert.equal(data.get('temperature', 'Z'), null);
});

test('le nuove letture invalidano la cache', () => {
  const { data } = setup([r('A', 10, T0 - 60_000), r('B', 20, T0 - 60_000)]);
  assert.equal(data.get('temperature').value, 15);
  data.add([r('A', 30, T0)]);
  assert.equal(data.get('temperature').value, 25);
});

test('la cache scade: stale ed età si aggiornano col tempo', () => {
  const { data, advance } = setup([r('A', 10, T0)]);
  assert.equal(data.get('temperature').stale, false);
  advance(6 * 60_000);
  const later = data.get('temperature');
  assert.equal(later.stale, true);
  assert.equal(later.ageMinutes, 6);
});

test('scarta letture vecchie di oltre 24 h, ignote o non valide; accetta ts in ms', () => {
  const { data } = setup([
    r('A', 10, T0 - 25 * 3600_000),
    { source: 'sim', sensor: 'A', metric: 'pm10', value: 1, ts: iso(T0) },
    { source: 'sim', sensor: 'A', metric: 'co2', value: Number.NaN, ts: iso(T0) },
    { source: 'sim', sensor: 'A', metric: 'co2', value: 500, ts: 'ieri' },
  ]);
  assert.deepEqual(data.list(), []);
  data.add([{ source: 'sim', sensor: 'A', metric: 'co2', value: 600, ts: T0 }]);
  assert.deepEqual(data.list(), ['co2']);
  assert.equal(data.get('co2').value, 600);
});

test('load sostituisce tutto', () => {
  const { data } = setup([r('A', 10, T0)]);
  data.load({ metrics, staleAfterMinutes: {}, readings: [r('B', 40, T0, 'co2')] });
  assert.deepEqual(data.list(), ['co2']);
  assert.equal(data.get('temperature'), null);
});
