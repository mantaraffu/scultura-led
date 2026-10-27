export default {
  name: 'Respiro',
  author: 'scultura-led',
  space: 'strip',
  metrics: ['pm10', 'aqi'],
  params: { speed: { type: 'number', label: 'Velocità', min: 0.1, max: 3, step: 0.1, default: 1 } },
  setup(p) { p.noStroke(); },
  draw(p, ctx, data) {
    p.background(0);
    const pm = data.get('pm10');
    const aq = data.get('aqi');
    const n = pm ? pm.norm : 0.5;
    const a = aq ? aq.norm : 0.5;
    for (let i = 0; i < 4; i++) {
      const { x, w, h } = ctx.column(i);
      const r = 40 + 180 * n;
      const alpha = 120 + 100 * a;
      p.fill(r, 80, 200, alpha);
      const y = h / 2 + 60 * Math.sin(ctx.time * ctx.params.speed + i);
      p.circle(x + w / 2, y, 60 + 40 * n);
    }
  },
};
