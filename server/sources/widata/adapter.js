import { formatApiTime, parseStations, parsePairs, parseRaw, parseCurrent } from './parse.js';

const HOUR_MS = 60 * 60 * 1000;
const CITY = 'città';
// Grandezze che WiData fornisce solo come media di tutti i punti.
const CITY_METRICS = ['pcount', 'air_quality_derived'];

// Esegue fn su tutti gli elementi, al massimo `limit` alla volta.
async function settleAll(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try { results[i] = { ok: true, value: await fn(items[i]) }; }
      catch (error) { results[i] = { ok: false, error }; }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export function createWidataSource({ client, group, metricMap, now = () => Date.now(), concurrency = 4 }) {
  let pairs = null;
  let backfilled = false;

  async function loadPairs() {
    const stations = parseStations(await client.get('/stations/env'));
    return parsePairs(await client.get(`/sensors/group/${group}`), stations, metricMap);
  }

  return {
    name: 'widata',
    async poll() {
      pairs ??= await loadPairs();
      const end = now();
      const start = end - (backfilled ? HOUR_MS : 24 * HOUR_MS);
      const range = `datetime_start=${formatApiTime(start)}&datetime_end=${formatApiTime(end)}`;
      const current = parseCurrent(await client.get('/stations/env/v2/data/current'));

      const results = await settleAll(pairs, concurrency, async (p) => {
        const json = await client.get(`/sensors/${p.sensorId}/data/raw/metric/${p.widataMetric}?${range}`);
        return parseRaw(json, { sensor: p.station, metric: p.metric })
          .map((r) => ({ source: 'widata', ...r, trend: current.trends[p.widataMetric] ?? null }));
      });

      if (results.length > 0 && results.every((r) => !r.ok)) {
        pairs = null;
        throw results[0].error;
      }
      backfilled = true;

      const city = CITY_METRICS
        .filter((m) => metricMap[m] && current.values[m] !== null && current.values[m] !== undefined)
        .map((m) => ({ source: 'widata', sensor: CITY, metric: metricMap[m], value: current.values[m], ts: current.ts, trend: current.trends[m] ?? null }));

      return results.filter((r) => r.ok).flatMap((r) => r.value).concat(city);
    },
  };
}
