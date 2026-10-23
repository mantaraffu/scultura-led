import { formatApiTime, parseStations, parsePairs, parseRaw, parseCurrent } from './parse.js';

const HOUR_MS = 60 * 60 * 1000;
const OVERLAP_MS = 10 * 60 * 1000;
const PAIRS_TTL_MS = 6 * HOUR_MS;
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
  let pairsAt = 0;
  let backfilled = false;
  let lastEnd = null; // fine della finestra dell'ultimo giro riuscito per intero

  async function loadPairs() {
    const stations = parseStations(await client.get('/stations/env'));
    return parsePairs(await client.get(`/sensors/group/${group}`), stations, metricMap);
  }

  // Le coppie si ricaricano ogni 6 ore e quando l'elenco è vuoto; se la ricarica fallisce si tengono le vecchie.
  async function ensurePairs(end) {
    if (pairs && pairs.length > 0 && end - pairsAt < PAIRS_TTL_MS) return;
    try {
      pairs = await loadPairs();
      pairsAt = end;
    } catch (err) {
      if (!pairs || pairs.length === 0) throw err;
    }
  }

  return {
    name: 'widata',
    async poll() {
      const end = now();
      await ensurePairs(end);
      const start = backfilled && lastEnd !== null
        ? Math.max(end - 24 * HOUR_MS, Math.min(end - HOUR_MS, lastEnd - OVERLAP_MS))
        : end - 24 * HOUR_MS;
      const range = `datetime_start=${formatApiTime(start)}&datetime_end=${formatApiTime(end)}`;
      let current;
      try {
        current = parseCurrent(await client.get('/stations/env/v2/data/current'));
      } catch {
        current = parseCurrent(null); // le letture grezze sono la fonte primaria
      }

      const results = await settleAll(pairs, concurrency, async (p) => {
        const json = await client.get(`/sensors/${p.sensorId}/data/raw/metric/${p.widataMetric}?${range}`);
        return parseRaw(json, { sensor: p.station, metric: p.metric })
          .map((r) => ({ source: 'widata', ...r, trend: current.trends[p.widataMetric] ?? null }));
      });

      if (results.length > 0 && results.every((r) => !r.ok)) {
        pairs = null;
        throw results[0].error;
      }
      if (results.every((r) => r.ok)) {
        backfilled = true;
        lastEnd = end;
      }

      const city = CITY_METRICS
        .filter((m) => current.ts && metricMap[m] && current.values[m] !== null && current.values[m] !== undefined)
        .map((m) => ({ source: 'widata', sensor: CITY, metric: metricMap[m], value: current.values[m], ts: current.ts, trend: current.trends[m] ?? null }));

      return results.filter((r) => r.ok).flatMap((r) => r.value).concat(city);
    },
  };
}
