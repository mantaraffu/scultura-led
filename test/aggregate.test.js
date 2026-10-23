import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalize, aggregate } from '../shared/aggregate.js';

const def = { unit: 'µg/m³', min: 0, max: 100 };
const T = Date.parse('2026-10-23T09:00:00Z');
const min = 60_000;
const row = (sensor, ago, value, extra = {}) =>
  ({ source: 'widata', sensor, metric: 'pm10', ts: T - ago * min, value, trend: null, ...extra });

test('normalize limita a 0..1', () => {
  assert.equal(normalize(50, def), 0.5);
  assert.equal(normalize(-10, def), 0);
  assert.equal(normalize(250, def), 1);
});

test('aggregate senza righe restituisce null', () => {
  assert.equal(aggregate([], def, { now: T }), null);
});

test('media delle ultime letture per sensore', () => {
  const rows = [row('P04', 20, 99), row('P05', 15, 30), row('P04', 5, 10)];
  const r = aggregate(rows, def, { now: T });
  assert.equal(r.value, 20); // (10 + 30) / 2: per P04 conta solo l'ultima
  assert.equal(r.norm, 0.2);
  assert.equal(r.unit, 'µg/m³');
  assert.equal(r.stale, false);
  assert.equal(r.ageMinutes, 5);
  assert.equal(r.history.length, 3);
});

test('le letture scadute vengono escluse se ce ne sono di fresche', () => {
  const rows = [row('P05', 45, 80), row('P04', 5, 10)];
  const r = aggregate(rows, def, { now: T, staleAfterMinutes: { widata: 30 } });
  assert.equal(r.value, 10);
  assert.equal(r.stale, false);
});

test('tutte scadute: media di tutte e stale true', () => {
  const rows = [row('P05', 50, 40), row('P04', 40, 20)];
  const r = aggregate(rows, def, { now: T, staleAfterMinutes: { widata: 30 } });
  assert.equal(r.value, 30);
  assert.equal(r.stale, true);
  assert.equal(r.ageMinutes, 40);
});

test('trend: l\'ultimo disponibile', () => {
  const rows = [row('P04', 20, 1, { trend: 'inc_high' }), row('P04', 10, 2), row('P05', 5, 3)];
  assert.equal(aggregate(rows, def, { now: T }).trend, 'inc_high');
});
