import { spaceSize, faceRect } from '../shared/layout.js';

// Il ctx che ricevono setup() e draw() delle scene (spec §6).
export function makeContext({ p, layout, space = 'strip', params = {}, brightness = 1 }) {
  const { width, height } = spaceSize(layout, space);
  return {
    space,
    width,
    height,
    params,
    brightness,
    time: 0,
    wrapX: (x) => ((x % width) + width) % width,
    // Le forme che attraversano un bordo ricompaiono dall'altro lato.
    wrap(fn) {
      for (const dx of [-width, 0, width]) {
        p.push();
        try {
          p.translate(dx, 0);
          fn(dx);
        } finally {
          p.pop();
        }
      }
    },
    column: (i) => faceRect(layout, space, i),
  };
}

// Parametri della scena: default dichiarati, valori numerici limitati a min/max, tipi rispettati.
export function resolveParams(defs = {}, values = {}) {
  const out = {};
  for (const [key, def] of Object.entries(defs ?? {})) {
    const v = values?.[key];
    if (typeof def?.default === 'number') {
      out[key] = Number.isFinite(v) ? Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, v)) : def.default;
    } else {
      out[key] = v !== undefined && typeof v === typeof def?.default ? v : def?.default;
    }
  }
  return out;
}
