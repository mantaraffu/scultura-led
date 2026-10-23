import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { createSimulator } from './simulator.js';
import { parseCsv, createReplay } from './replay.js';
import { loadCredentials } from './widata/credentials.js';
import { createWidataClient } from './widata/client.js';
import { createWidataSource } from './widata/adapter.js';

export function createSource(entry, { metrics, configDir, now = () => Date.now() }) {
  switch (entry.type) {
    case 'simulator':
      return createSimulator({ metrics, sensors: entry.sensors, now });
    case 'replay': {
      const file = join(dirname(configDir), entry.file);
      return createReplay({ rows: parseCsv(readFileSync(file, 'utf8')), speed: entry.speed, now });
    }
    case 'widata': {
      const { email, password } = loadCredentials(configDir, entry.credentials);
      const client = createWidataClient({ baseUrl: entry.baseUrl, email, password, now });
      return createWidataSource({ client, group: entry.group, metricMap: entry.metricMap, now });
    }
    default:
      throw new Error(`Tipo di fonte sconosciuto: ${entry.type}`);
  }
}
