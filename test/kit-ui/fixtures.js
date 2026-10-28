export const METRICS = {
  temperature: { label: 'Temperatura', unit: '°C', min: -5, max: 40 },
  pm10: { label: 'PM10', unit: 'µg/m³', min: 0, max: 100 },
};

export const SCENE_SOURCE = `export default {
  name: 'La mia scena',
  space: 'strip',
  metrics: ['temperature'],
  params: {
    velocita: { type: 'number', label: 'Velocità', min: 0, max: 2, step: 0.1, default: 0.5 },
  },
  draw(p, ctx, data) {
    const t = data.get('temperature');
    p.rect(0, 0, t ? t.norm * 100 : 0, 10);
  },
};
`;

export function fakeSim(metrics = METRICS) {
  const overrides = {};
  const clock = {
    speed: 1,
    paused: false,
    now: () => 1000000,
    setSpeed(n) { this.speed = n; },
    pause() { this.paused = true; },
    resume() { this.paused = false; },
  };
  const data = {
    list: () => Object.keys(metrics),
    get(metric) {
      if (!metrics[metric]) return null;
      if (overrides[metric]?.missing) return null;
      const base = metric === 'temperature' ? 20 : 45;
      const value = overrides[metric]?.value ?? base;
      const def = metrics[metric];
      return {
        value,
        norm: (value - def.min) / (def.max - def.min),
        unit: def.unit,
        stale: overrides[metric]?.stale === true,
        ageMinutes: overrides[metric]?.stale ? 45 : 1,
        trend: 'stabile',
        history: Array.from({ length: 24 }, (_, i) => ({ ts: 1000000 + i * 3600000, value: base + (i % 4) })),
      };
    },
  };
  return {
    data,
    clock,
    tick: async () => {},
    setOverride(metric, patch) { overrides[metric] = { ...overrides[metric], ...patch }; },
    clearOverride(metric) { delete overrides[metric]; },
    overrides: () => Object.fromEntries(Object.entries(overrides).map(([k, v]) => [k, { ...v }])),
  };
}

export function fakeStage() {
  const calls = [];
  let broken = null;
  let frames = 10;
  return {
    calls,
    run(mod, opts) { calls.push(['run', mod, opts]); broken = null; return true; },
    stop() { calls.push(['stop']); },
    setParams(params) { calls.push(['setParams', params]); },
    stats() { frames += 10; return { fps: 60, frames, running: !broken, since: 0 }; },
    error: () => broken,
    // la scena si rompe: come quando draw() lancia sul dato mancante
    fail(err) { broken = err; },
  };
}

export function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}
