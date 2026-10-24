// Scena di riserva: bande sature che scendono lentamente, nessun dato richiesto.
const BANDS = 14;

export default {
  name: 'Riserva',
  author: 'scultura-led',
  space: 'strip',
  metrics: [],
  params: {},
  setup(p) {
    p.colorMode(p.HSB, 360, 100, 100);
    p.noStroke();
  },
  draw(p, ctx) {
    p.background(0);
    const h = ctx.height / BANDS;
    for (let i = 0; i < BANDS; i++) {
      const hue = (ctx.time * 12 + (i * 360) / BANDS) % 360;
      const y = (i * h + ctx.time * 20) % ctx.height;
      p.fill(hue, 80, 90);
      p.rect(0, y, ctx.width, h * 0.6);
      p.rect(0, y - ctx.height, ctx.width, h * 0.6);
    }
  },
};
