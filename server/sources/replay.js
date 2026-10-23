export function parseCsv(text) {
  const [header, ...lines] = text.trim().split(/\r?\n/);
  const cols = header.split(',').map((c) => c.trim());
  return lines
    .map((line) => Object.fromEntries(line.split(',').map((v, i) => [cols[i], v.trim()])))
    .map((o) => ({ ts: Date.parse(o.ts), sensor: o.sensor, metric: o.metric, value: Number(o.value) }))
    .filter((r) => Number.isFinite(r.ts) && Number.isFinite(r.value))
    .sort((a, b) => a.ts - b.ts);
}

// Rilegge le righe comprimendo il tempo di `speed` volte; le letture escono con l'ora attuale.
export function createReplay({ rows, speed = 60, now = () => Date.now() }) {
  let start = now();
  let next = 0;
  const first = rows.length ? rows[0].ts : 0;
  return {
    name: 'replay',
    async poll() {
      if (rows.length === 0) return [];
      if (next >= rows.length) {
        start = now();
        next = 0;
      }
      const elapsed = (now() - start) * speed;
      const out = [];
      while (next < rows.length && rows[next].ts - first <= elapsed) {
        const r = rows[next++];
        const ts = new Date(start + (r.ts - first) / speed).toISOString();
        out.push({ source: 'replay', sensor: r.sensor, metric: r.metric, value: r.value, ts, trend: null });
      }
      return out;
    },
  };
}
