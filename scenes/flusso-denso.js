// Scena di collaudo dinamica: un plasma calcolato pixel per pixel (onde che si incrociano e anelli che
// pulsano), con sopra centinaia di scie veloci. Piena e in moto ovunque, così ogni pannello ha lavoro.
const N = 1024;
const SIN = new Float32Array(N);
for (let i = 0; i < N; i++) SIN[i] = Math.sin((i / N) * Math.PI * 2);
const sin = (v) => SIN[((v | 0) % N + N) % N];

// Tavolozza di 256 colori saturi che girano nel tempo.
const PAL = new Uint8Array(256 * 3);
for (let i = 0; i < 256; i++) {
  const a = (i / 256) * Math.PI * 2;
  PAL[i * 3] = 128 + 127 * Math.sin(a);
  PAL[i * 3 + 1] = 128 + 127 * Math.sin(a + 2.1);
  PAL[i * 3 + 2] = 128 + 127 * Math.sin(a + 4.2);
}

const STREAKS = 400;
let streaks = null;
let rings = null;

export default {
  name: 'Flusso denso',
  author: 'scultura-led',
  space: 'strip',
  metrics: [],
  params: { speed: { min: 0, max: 4, default: 1 } },
  setup(p, ctx) {
    const { width: W, height: H } = ctx;
    // Distanza di ogni pixel da due centri fissi: gli anelli si muovono cambiando fase, senza sqrt per fotogramma.
    rings = [new Float32Array(W * H), new Float32Array(W * H)];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        rings[0][y * W + x] = Math.hypot(x - W * 0.3, y - H * 0.35);
        rings[1][y * W + x] = Math.hypot(x - W * 0.7, y - H * 0.7);
      }
    }
    streaks = Array.from({ length: STREAKS }, () => ({
      x: Math.random() * W, y: Math.random() * H, v: 2 + Math.random() * 10, len: 6 + Math.random() * 30,
    }));
  },
  draw(p, ctx) {
    const { width: W, height: H } = ctx;
    const t = ctx.time * 60 * ctx.params.speed;

    if (rings) {
      p.loadPixels();
      const d = p.pixelDensity();
      const pw = W * d;
      const shift = t * 1.5;
      for (let y = 0; y < H; y++) {
        const wy = sin(y * 7 - t * 3) + sin(y * 2 + t);
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          const v = sin(x * 9 + t * 4) + wy + sin((x + y) * 5 + t * 2)
            + sin(rings[0][i] * 22 - t * 6) + sin(rings[1][i] * 30 + t * 5);
          const c = (((v + 5) * 25.6 + shift) | 0) & 255;
          const r = PAL[c * 3];
          const g = PAL[c * 3 + 1];
          const b = PAL[c * 3 + 2];
          for (let j = 0; j < d; j++) {
            let k = 4 * ((y * d + j) * pw + x * d);
            for (let q = 0; q < d; q++, k += 4) {
              p.pixels[k] = r;
              p.pixels[k + 1] = g;
              p.pixels[k + 2] = b;
              p.pixels[k + 3] = 255;
            }
          }
        }
      }
      p.updatePixels();
    } else {
      p.background(0);
    }

    // Scie bianche e nere che cadono a velocità diverse: contrasto netto sopra il plasma.
    p.strokeWeight(1);
    for (const [n, s] of (streaks ?? []).entries()) {
      s.y += s.v * ctx.params.speed;
      if (s.y - s.len > H) {
        s.y = -Math.random() * 50;
        s.x = Math.random() * W;
      }
      p.stroke(n % 2 ? 255 : 0);
      p.line(s.x, s.y - s.len, s.x, s.y);
    }
  },
};
