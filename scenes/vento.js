export default {
  name: 'Vento',
  author: 'scultura-led',
  space: 'panorama',
  metrics: ['wind_speed', 'wind_dir'],
  params: { trails: { type: 'number', label: 'Scie', min: 1, max: 8, step: 1, default: 4 } },
  setup(p) { p.noStroke(); },
  draw(p, ctx, data) {
    p.background(0);
    const ws = data.get('wind_speed');
    const wd = data.get('wind_dir');
    const speed = ws ? ws.norm : 0.5;
    const dir = wd ? wd.value : 180;
    const rad = (dir / 180) * Math.PI;
    for (let i = 0; i < ctx.params.trails; i++) {
      const x = ctx.wrapX(ctx.time * 120 * speed + i * 90);
      const y = 100 + i * 80;
      p.fill(180, 220, 255, 180);
      p.push();
      p.translate(x, y);
      p.rotate(rad);
      p.rect(-40, -2, 80, 4);
      p.pop();
    }
  },
};
