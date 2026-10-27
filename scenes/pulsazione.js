export default {
  name: 'Pulsazione',
  author: 'scultura-led',
  space: 'strip',
  metrics: ['noise'],
  params: { intensity: { type: 'number', label: 'Intensità', min: 0, max: 1, step: 0.05, default: 0.6 } },
  setup(p) { p.noStroke(); p.colorMode(p.HSB, 360, 100, 100); },
  draw(p, ctx, data) {
    p.background(0);
    const m = data.get('noise');
    const n = m ? m.norm : 0.5;
    const pulse = 0.5 + 0.5 * Math.sin(ctx.time * 2);
    const d = 80 + 200 * n * pulse * ctx.params.intensity;
    p.fill(10, 90, 100);
    p.circle(ctx.width / 2, ctx.height / 2, d);
  },
};
