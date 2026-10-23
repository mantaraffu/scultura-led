import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createStore } from '../server/store/store.js';

const metrics = { pm10: { unit: 'µg/m³', min: 0, max: 100 } };
const T = Date.parse('2026-10-23T09:00:00Z');
const r = (sensor, ts, value) => ({ source: 'widata', sensor, metric: 'pm10', value, ts, trend: null });

test('add restituisce solo le letture nuove', () => {
  const store = createStore({ metrics, now: () => T });
  const first = store.add([r('P04', '2026-10-23T08:50:00+00:00', 12)]);
  assert.equal(first.length, 1);
  assert.equal(first[0].ts, '2026-10-23T08:50:00.000Z');
  assert.equal(store.add([r('P04', '2026-10-23T08:50:00Z', 12)]).length, 0);
});

test('add scarta grandezze sconosciute, valori e date non validi', () => {
  const store = createStore({ metrics, now: () => T });
  const out = store.add([
    { ...r('P04', '2026-10-23T08:50:00Z', 1), metric: 'boh' },
    r('P04', '2026-10-23T08:51:00Z', null),
    r('P04', 'ieri', 3),
  ]);
  assert.equal(out.length, 0);
});

test('get aggrega e filtra per sensore', () => {
  const store = createStore({ metrics, now: () => T });
  store.add([r('P04', '2026-10-23T08:55:00Z', 10), r('P05', '2026-10-23T08:55:00Z', 30)]);
  assert.equal(store.get('pm10').value, 20);
  assert.equal(store.get('pm10', 'P05').value, 30);
  assert.equal(store.get('pm10', 'P99'), null);
  assert.equal(store.get('co2'), null);
  assert.deepEqual(store.list(), ['pm10']);
});

test('le letture oltre 24 h vengono cancellate', () => {
  const store = createStore({ metrics, now: () => T });
  store.add([r('P04', '2026-10-22T08:00:00Z', 10), r('P04', '2026-10-23T08:00:00Z', 20)]);
  assert.equal(store.rows().length, 1);
});

test('i dati sopravvivono alla riapertura del file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'store-'));
  try {
    const path = join(dir, 'store.db');
    const a = createStore({ path, metrics, now: () => T });
    a.add([r('P04', '2026-10-23T08:55:00Z', 42)]);
    a.close();
    const b = createStore({ path, metrics, now: () => T });
    assert.equal(b.get('pm10').value, 42);
    b.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('add scarta le letture più vecchie di 24 h: non vengono né salvate né restituite', () => {
  const store = createStore({ metrics, now: () => T });
  const out = store.add([r('P04', '2026-10-22T08:00:00Z', 10), r('P04', '2026-10-23T08:00:00Z', 20)]);
  assert.deepEqual(out.map((x) => x.value), [20]);
});

test('grandezze come "constructor" o "__proto__" non passano per proprietà ereditate', () => {
  const store = createStore({ metrics, now: () => T });
  const out = store.add([
    { ...r('P04', '2026-10-23T08:50:00Z', 1), metric: 'constructor' },
    { ...r('P04', '2026-10-23T08:50:00Z', 1), metric: '__proto__' },
  ]);
  assert.equal(out.length, 0);
  assert.equal(store.get('constructor'), null);
  assert.equal(store.get('toString'), null);
});

test('indici su (metric, ts) e su ts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'store-'));
  try {
    const path = join(dir, 'store.db');
    createStore({ path, metrics, now: () => T }).close();
    const { default: Database } = await import('better-sqlite3');
    const db = new Database(path, { readonly: true });
    const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'index'").all().map((i) => i.name);
    db.close();
    assert.ok(names.includes('readings_metric_ts') && names.includes('readings_ts'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
