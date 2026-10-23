// Verifica manuale: login, elenco punti, un giro completo di letture. Non stampa token né password.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadCredentials } from '../sources/widata/credentials.js';
import { createWidataClient } from '../sources/widata/client.js';
import { createWidataSource } from '../sources/widata/adapter.js';

const configDir = fileURLToPath(new URL('../../config/', import.meta.url));
const entry = JSON.parse(readFileSync(`${configDir}sources.json`, 'utf8')).sources.find((s) => s.type === 'widata');
let credentials;
try {
  credentials = loadCredentials(configDir, entry.credentials);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
const { email, password } = credentials;

const client = createWidataClient({ baseUrl: entry.baseUrl, email, password });
const stations = await client.get('/stations/env');
console.log('Login riuscito. Punti:', stations.stations.map((s) => `${s.stationName} (${s.address})`).join(', '));

const source = createWidataSource({ client, group: entry.group, metricMap: entry.metricMap });
const readings = await source.poll();
const byMetric = {};
for (const r of readings) byMetric[r.metric] = (byMetric[r.metric] ?? 0) + 1;
console.log('Letture delle ultime 24 h per grandezza:', byMetric);
const last = readings.reduce((a, r) => (r.ts > a ? r.ts : a), '');
console.log('Lettura più recente:', last);
