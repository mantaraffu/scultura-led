import Database from 'better-sqlite3';
import { aggregate, DAY_MS } from '../../shared/aggregate.js';

export function createStore({ path = ':memory:', metrics, staleAfterMinutes = {}, now = () => Date.now() }) {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.exec(`CREATE TABLE IF NOT EXISTS readings (
    source TEXT NOT NULL, sensor TEXT NOT NULL, metric TEXT NOT NULL,
    ts INTEGER NOT NULL, value REAL NOT NULL, trend TEXT,
    PRIMARY KEY (source, sensor, metric, ts))`);
  db.exec('CREATE INDEX IF NOT EXISTS readings_metric_ts ON readings (metric, ts)');
  db.exec('CREATE INDEX IF NOT EXISTS readings_ts ON readings (ts)');
  const known = (name) => typeof name === 'string' && Object.hasOwn(metrics, name);

  const insert = db.prepare(
    'INSERT OR IGNORE INTO readings (source, sensor, metric, ts, value, trend) VALUES (?, ?, ?, ?, ?, ?)');
  const prune = db.prepare('DELETE FROM readings WHERE ts < ?');
  const byMetric = db.prepare('SELECT * FROM readings WHERE metric = ? AND ts >= ? ORDER BY ts');
  const all = db.prepare('SELECT * FROM readings WHERE ts >= ? ORDER BY ts');
  const metricNames = db.prepare('SELECT DISTINCT metric FROM readings WHERE ts >= ? ORDER BY metric');

  const toReading = (row) => ({ ...row, ts: new Date(row.ts).toISOString() });

  const insertAll = db.transaction((readings) => {
    const accepted = [];
    const oldest = now() - DAY_MS; // ciò che si trasmette deve stare anche nello store
    for (const r of readings) {
      const ts = Date.parse(r.ts);
      if (!known(r.metric) || !Number.isFinite(r.value) || !Number.isFinite(ts) || ts < oldest) continue;
      const res = insert.run(r.source, r.sensor, r.metric, ts, r.value, r.trend ?? null);
      if (res.changes === 1) accepted.push({ ...r, ts: new Date(ts).toISOString(), trend: r.trend ?? null });
    }
    return accepted;
  });

  return {
    add(readings) {
      const accepted = insertAll(readings);
      prune.run(now() - DAY_MS);
      return accepted;
    },
    get(metric, sensor) {
      if (!known(metric)) return null;
      const def = metrics[metric];
      const rows = byMetric.all(metric, now() - DAY_MS).filter((r) => sensor === undefined || r.sensor === sensor);
      return aggregate(rows, def, { now: now(), staleAfterMinutes });
    },
    list() {
      return metricNames.all(now() - DAY_MS).map((r) => r.metric).filter(known);
    },
    rows() {
      return all.all(now() - DAY_MS).map(toReading);
    },
    close() {
      db.close();
    },
  };
}
