import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  formatApiTime, parseStations, parsePairs, parseRaw, parseCurrent,
} from '../../server/sources/widata/parse.js';

const fx = (f) => JSON.parse(readFileSync(new URL(`../fixtures/widata/${f}.json`, import.meta.url), 'utf8'));
const metricMap = JSON.parse(readFileSync(new URL('../../config/sources.json', import.meta.url), 'utf8'))
  .sources.find((s) => s.type === 'widata').metricMap;

test('formatApiTime: UTC senza Z né millisecondi', () => {
  assert.equal(formatApiTime(Date.parse('2026-10-23T09:17:46.123Z')), '2026-10-23T09:17:46');
});

test('parseStations: 5 punti con nome e coordinate', () => {
  const s = parseStations(fx('stations_env'));
  assert.equal(s.size, 5);
  assert.deepEqual(s.get('accademia_arte_ss-P04'),
    { name: 'P04', address: 'Piazza d’Italia (Angolo via Roma)', lat: 40.72484, long: 8.56451 });
});

test('parsePairs: 20 coppie sensore×grandezza sui punti assegnati', () => {
  const pairs = parsePairs(fx('sensors_group'), parseStations(fx('stations_env')), metricMap);
  assert.equal(pairs.length, 20); // P04: 8 + 3, P05/P06/P07: 3 ciascuno
  assert.ok(pairs.some((p) => p.sensorId === '2cf7f1c07170017c_1' && p.widataMetric === 'pm10'
    && p.metric === 'pm10' && p.station === 'P04-advanced_s800'));
  assert.ok(pairs.every((p) => p.station !== null));
});

test('parsePairs: punto con due dispositivi attivi → nome<punto>-<modello>, altrimenti il solo punto', () => {
  const pairs = parsePairs(fx('sensors_group'), parseStations(fx('stations_env')), metricMap);
  const count = (st) => pairs.filter((p) => p.station === st).length;
  assert.equal(count('P04-advanced_s800'), 8);
  assert.equal(count('P04-base_s2103'), 3);
  assert.equal(count('P04'), 0);
  for (const st of ['P05', 'P06', 'P07']) assert.equal(count(st), 3);
});

test('parseRaw: 97 letture con ts ISO', () => {
  const out = parseRaw(fx('raw_pm10_P04'), { sensor: 'P04', metric: 'pm10' });
  assert.equal(out.length, 97);
  assert.deepEqual(out[0], { sensor: 'P04', metric: 'pm10', value: 4, ts: '2026-10-22T09:19:23.000Z' });
});

test('parseRaw scarta i valori nulli', () => {
  const out = parseRaw({ time: ['2026-10-23T08:00:00+00:00', '2026-10-23T08:10:00+00:00'], data: [null, 3] },
    { sensor: 'P04', metric: 'pm10' });
  assert.equal(out.length, 1);
});

test('parseCurrent: trend e valori, anche nulli', () => {
  const c = parseCurrent(fx('current'));
  assert.equal(c.ts, '2026-10-23T09:10:00.000Z');
  assert.equal(c.values.pcount, 121);
  assert.equal(c.trends.pcount, 'inc_high');
  assert.equal(c.values.pm10, null);
  assert.equal(c.trends.CO2, 'dec_low');
});

test('parseCurrent tollera forme inattese', () => {
  assert.deepEqual(parseCurrent({}), { ts: null, trends: {}, values: {} });
  assert.deepEqual(parseCurrent({ time: 'boh', metrics: { pm10: { data: 3 } } }),
    { ts: null, trends: { pm10: null }, values: { pm10: 3 } });
  assert.deepEqual(parseCurrent(null), { ts: null, trends: {}, values: {} });
});
