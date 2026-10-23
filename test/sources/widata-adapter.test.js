import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createWidataSource } from '../../server/sources/widata/adapter.js';

const fx = (f) => JSON.parse(readFileSync(new URL(`../fixtures/widata/${f}.json`, import.meta.url), 'utf8'));
const metricMap = JSON.parse(readFileSync(new URL('../../config/sources.json', import.meta.url), 'utf8'))
  .sources.find((s) => s.type === 'widata').metricMap;
const NOW = Date.parse('2026-10-23T09:18:00Z');

function fakeClient({ failRaw = false, failCurrent = null, failPm10 = false } = {}) {
  const paths = [];
  return {
    paths,
    async get(path) {
      paths.push(path);
      if (path === '/stations/env') return fx('stations_env');
      if (path === '/sensors/group/accademia_arte_ss') return fx('sensors_group');
      if (path === '/stations/env/v2/data/current') {
        if (failCurrent === 'http') throw new Error('WiData: errore 502');
        if (failCurrent === 'shape') return { unexpected: true };
        return fx('current');
      }
      if (path.includes('/data/raw/')) {
        if (failRaw) throw new Error('WiData: errore 500');
        if (failPm10 && path.startsWith('/sensors/2cf7f1c07170017c_1/data/raw/metric/pm10?')) throw new Error('WiData: errore 500');
        if (path.startsWith('/sensors/2cf7f1c07170017c_1/data/raw/metric/pm10?')) return fx('raw_pm10_P04');
        return { time: [], data: [] };
      }
      throw new Error(`percorso inatteso ${path}`);
    },
  };
}

test('primo poll: 24 h di letture grezze più affollamento e AQI', async () => {
  const client = fakeClient();
  const src = createWidataSource({ client, group: 'accademia_arte_ss', metricMap, now: () => NOW });
  const out = await src.poll();

  const pm10 = out.filter((r) => r.metric === 'pm10');
  assert.equal(pm10.length, 97);
  assert.deepEqual(pm10[0], { source: 'widata', sensor: 'P04-advanced_s800', metric: 'pm10', value: 4, ts: '2026-10-22T09:19:23.000Z', trend: null });

  const people = out.find((r) => r.metric === 'people');
  assert.deepEqual(people, { source: 'widata', sensor: 'città', metric: 'people', value: 121, ts: '2026-10-23T09:10:00.000Z', trend: 'inc_high' });
  assert.equal(out.find((r) => r.metric === 'aqi').value, 62);

  const raw = client.paths.filter((p) => p.includes('/data/raw/'));
  assert.equal(raw.length, 20);
  assert.ok(raw[0].endsWith('datetime_start=2026-10-22T09:18:00&datetime_end=2026-10-23T09:18:00'));
});

test('poll successivi: finestra dall\'ultima fine riuscita meno 10 min e coppie non ricaricate', async () => {
  const client = fakeClient();
  const src = createWidataSource({ client, group: 'accademia_arte_ss', metricMap, now: () => NOW });
  await src.poll();
  client.paths.length = 0;
  await src.poll();
  assert.ok(!client.paths.includes('/stations/env'));
  const raw = client.paths.filter((p) => p.includes('/data/raw/'));
  assert.ok(raw[0].endsWith('datetime_start=2026-10-23T09:08:00&datetime_end=2026-10-23T09:18:00'));
});

test('tutte le coppie in errore: eccezione', async () => {
  const src = createWidataSource({ client: fakeClient({ failRaw: true }), group: 'accademia_arte_ss', metricMap, now: () => NOW });
  await assert.rejects(src.poll(), /500/);
});

const HOUR = 3600_000;
const startOf = (client) => client.paths.filter((p) => p.includes('/data/raw/'))[0].match(/datetime_start=([^&]+)/)[1];

test('dopo un\'interruzione la finestra riparte da 10 min prima dell\'ultimo poll riuscito', async () => {
  let t = NOW;
  const client = fakeClient();
  const src = createWidataSource({ client, group: 'accademia_arte_ss', metricMap, now: () => t });
  await src.poll();
  client.paths.length = 0;
  t = NOW + 3 * HOUR;
  await src.poll();
  assert.equal(startOf(client), '2026-10-23T09:08:00');
  client.paths.length = 0;
  t = NOW + 40 * HOUR; // oltre 24 h: tetto a 24 h
  await src.poll();
  assert.equal(startOf(client), '2026-10-24T01:18:00');
});

test('le coppie vengono ricaricate dopo 6 h', async () => {
  let t = NOW;
  const client = fakeClient();
  const src = createWidataSource({ client, group: 'accademia_arte_ss', metricMap, now: () => t });
  await src.poll();
  client.paths.length = 0;
  t = NOW + 5 * HOUR;
  await src.poll();
  assert.ok(!client.paths.includes('/stations/env'));
  client.paths.length = 0;
  t = NOW + 6 * HOUR;
  await src.poll();
  assert.ok(client.paths.includes('/stations/env'));
});

test('backfill di 24 h rifatto se una coppia è fallita al primo giro', async () => {
  const client = fakeClient({ failPm10: true });
  const src = createWidataSource({ client, group: 'accademia_arte_ss', metricMap, now: () => NOW });
  const out = await src.poll();
  assert.equal(out.filter((r) => r.metric === 'pm10').length, 0);
  client.paths.length = 0;
  await src.poll();
  assert.equal(startOf(client), '2026-10-22T09:18:00');
});

for (const failCurrent of ['http', 'shape']) {
  test(`data/current in errore (${failCurrent}): le letture grezze arrivano lo stesso`, async () => {
    const src = createWidataSource({ client: fakeClient({ failCurrent }), group: 'accademia_arte_ss', metricMap, now: () => NOW });
    const out = await src.poll();
    const pm10 = out.filter((r) => r.metric === 'pm10');
    assert.equal(pm10.length, 97);
    assert.equal(pm10[0].trend, null);
    assert.equal(out.some((r) => r.sensor === 'città'), false);
  });
}
