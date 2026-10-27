export default {
  name: 'Affollamento',
  author: 'scultura-led',
  space: 'strip',
  metrics: ['people'],
  params: { size: { type: 'number', label: 'Dimensione', min: 4, max: 24, step: 1, default: 10 } },
  setup(p) { p.noStroke(); },
  draw(p, ctx, data) {
    p.background(0);
    const m = data.get('people');
    const n = m ? m.norm : 0.3;
    const count = Math.round(20 + 200 * n);
    p.fill(255, 200, 80, 200);
    for (let i = 0; i < count; i++) {
      const x = (i * 37) % ctx.width;
      const y = (i * 73) % ctx.height;
      p.circle(x, y, ctx.params.size);
    }
  },
};
