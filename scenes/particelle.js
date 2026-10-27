// Sistema particellare: quantità ∝ persone, colore ∝ temperatura, vento ∝ movimento (tutti i pannelli).
let particles = [];

export default {
  name: 'Particelle',
  author: 'scultura-led',
  space: 'panorama',
  metrics: ['people', 'temperature', 'wind_speed', 'wind_dir'],
  params: { force: { type: 'number', label: 'Forza vento', min: 0.1, max: 3, step: 0.1, default: 1 } },
  setup(p) {
    p.colorMode(p.HSB, 360, 100, 100);
    p.noStroke();
    particles = [];
  },
  draw(p, ctx, data) {
    p.background(0);
    const people = data.get('people');
    const temp = data.get('temperature');
    const wind = data.get('wind_speed');
    const dir = data.get('wind_dir');

    const n = people ? people.norm : 0.3;
    const t = temp ? temp.norm : 0.5;
    const w = wind ? wind.norm : 0.5;
    const angle = dir ? (dir.value / 180) * Math.PI : 0;
    const windMag = (0.05 + 0.4 * w) * ctx.params.force;
    const windVec = { x: Math.cos(angle) * windMag, y: Math.sin(angle) * windMag };

    const target = Math.round(40 + 300 * n);
    while (particles.length < target) particles.push(makeParticle(p, ctx));
    if (particles.length > target) particles.splice(target);

    for (let i = particles.length - 1; i >= 0; i--) {
      const pt = particles[i];
      pt.acc.x = windVec.x;
      pt.acc.y = windVec.y;
      pt.vel.x += pt.acc.x;
      pt.vel.y += pt.acc.y;
      pt.pos.x = ctx.wrapX(pt.pos.x + pt.vel.x);
      pt.pos.y = (pt.pos.y + pt.vel.y + ctx.height) % ctx.height;
      pt.life -= 1.5;
      pt.vel.x *= 0.98;
      pt.vel.y *= 0.98;
      pt.acc.x = 0; pt.acc.y = 0;

      const hue = 220 - 200 * t; // blu -> rosso
      p.fill(hue, 90, 100, Math.max(0, pt.life));
      p.circle(pt.pos.x, pt.pos.y, pt.size);

      if (pt.life <= 0) {
        particles[i] = makeParticle(p, ctx);
      }
    }
  },
};

function makeParticle(p, ctx) {
  return {
    pos: { x: Math.random() * ctx.width, y: Math.random() * ctx.height },
    vel: { x: (Math.random() - 0.5) * 0.5, y: (Math.random() - 0.5) * 0.5 - 0.5 },
    acc: { x: 0, y: 0 },
    life: 80 + Math.random() * 40,
    size: 3 + Math.random() * 4,
  };
}
