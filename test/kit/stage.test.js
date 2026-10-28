import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStage, createGuard, TURN_LIMIT_MS } from '../../kit/stage.js';
import { compileScene } from '../../kit/compile.js';
import { resolveLayout } from '#shared/layout.js';
import { fakeP5 } from '../helpers/fake-p5.js';

const layout = resolveLayout({});
const data = { get: () => null, list: () => [] };

function make(opts = {}) {
  let sketch = null;
  const p = fakeP5();
  const errors = [];
  const frames = [];
  const stage = createStage({
    container: {},
    p5Factory: (fn) => { fn(p); sketch = p; return p; },
    layout,
    getData: () => data,
    onError: (e) => errors.push(e),
    onFrame: (s) => frames.push(s),
    now: () => 1000,
    ...opts,
  });
  return { stage, p, errors, frames, sketch: () => sketch };
}

test('stage: crea la tela giusta, disegna e misura fps e tempo', async () => {
  let clock = 1000;
  const { stage, p, sketch, errors } = make({ now: () => clock });
  const mod = await compileScene(`
    export default {
      name: 'Prova',
      space: 'strip',
      setup(p) { p.rect(1, 2, 3, 4); },
      draw(p, ctx) { p.rect(0, 0, ctx.params.n ?? 1, ctx.time); },
    };
  `);
  assert.equal(stage.run(mod), true);
  sketch().setup();
  assert.deepEqual(p.callsOf('createCanvas'), [[512, 896]]);
  assert.deepEqual(p.callsOf('rect')[0], [1, 2, 3, 4]);
  clock = 1500;
  sketch().draw();
  assert.deepEqual(p.callsOf('rect')[1], [0, 0, 1, 0.5]);
  assert.equal(stage.stats().frames, 1);
  assert.equal(stage.stats().fps, 60);
  assert.equal(stage.stats().running, true);
  assert.equal(stage.error(), null);
  assert.equal(errors.length, 0);
});

test('stage: parametri cambiati senza riavviare', async () => {
  let made = 0;
  const { stage, p } = make({ p5Factory: (fn) => { made++; fn(p); p5Sketch = p; return p; } });
  let p5Sketch = null;
  const mod = await compileScene(`
    export default {
      name: 'Par',
      space: 'strip',
      params: { n: { type: 'number', min: 0, max: 9, default: 1 } },
      draw(p, ctx) { p.rect(0, 0, ctx.params.n, 1); },
    };
  `);
  stage.run(mod);
  p5Sketch.setup();
  p5Sketch.draw();
  assert.deepEqual(p.callsOf('rect')[0], [0, 0, 1, 1]);
  stage.setParams({ n: 3 });
  p5Sketch.draw();
  assert.deepEqual(p.callsOf('rect')[1], [0, 0, 3, 1]);
  assert.equal(made, 1, 'p5 non viene ricreato');
});

test('stage: errore in setup ferma la scena e riporta la riga', async () => {
  const { stage, p, sketch } = make();
  const mod = await compileScene(`
    export default {
      name: 'Rotta',
      space: 'strip',
      setup() {
        nope();
      },
      draw() {},
    };
  `);
  stage.run(mod);
  sketch().setup();
  const err = stage.error();
  assert.match(err.text, /nope/);
  assert.equal(err.line, 6);
  assert.equal(stage.stats().running, false);
  assert.equal(p.callsOf('noLoop').length, 1);
});

test('stage: errore in draw ferma la scena e conserva l\'ultimo fotogramma', async () => {
  const { stage, p, sketch } = make();
  const mod = await compileScene(`
    export default {
      name: 'Rotta',
      space: 'strip',
      draw(p) {
        p.rect(0, 0, 10, 10);
        null.x;
      },
    };
  `);
  stage.run(mod);
  sketch().setup();
  sketch().draw();
  assert.match(stage.error().text, /Il dato non c'è/);
  assert.equal(p.callsOf('rect').length, 1);
  assert.equal(p.callsOf('noLoop').length, 1);
  assert.equal(stage.stats().running, false);
});

test('stage: ciclo che non finisce bloccato dalla guardia', async () => {
  const { stage, sketch } = make();
  const mod = await compileScene('export default { name: "Loop", space: "strip", draw() { while (true) {} } };');
  stage.run(mod);
  sketch().setup();
  sketch().draw();
  assert.match(stage.error().text, /più di 2 second/);
});

test('guardia: ferma per tempo, non per numero di giri', () => {
  // Mezzo milione di giri (512 x 896 pixel) è una scena lecita, solo fitta.
  let clock = 0;
  const g = createGuard({ now: () => clock });
  g.begin();
  for (let i = 0; i < 512 * 896; i++) g.guard();
  assert.equal(clock, 0, 'nessun errore: i giri sono tanti ma il tempo è poco');

  g.begin();
  clock = TURN_LIMIT_MS + 1;
  assert.throws(() => { for (let i = 0; i < 100000; i++) g.guard(); }, /gira da troppo tempo/);

  // begin() riapre il tempo a ogni fotogramma.
  clock = TURN_LIMIT_MS + 1;
  g.begin();
  for (let i = 0; i < 100000; i++) g.guard();
});

test('guardia: una scena fitta ma veloce arriva in fondo al disegno', async () => {
  const { stage, p, sketch } = make();
  const mod = await compileScene(`
    export default {
      name: 'Fitta', space: 'strip',
      draw(p, ctx) {
        for (let x = 0; x < 512; x++) {
          for (let y = 0; y < 896; y++) { if ((x + y) % 50000 === 0) p.rect(x, y, 3, 3); }
        }
        p.rect(1, 1, 1, 1);
      },
    };
  `);
  stage.run(mod);
  sketch().setup();
  sketch().draw();
  assert.equal(stage.error(), null, 'mezzo milione di giri non è un ciclo infinito');
  assert.equal(p.callsOf('rect').at(-1)[0], 1, 'il disegno è arrivato in fondo');
});

test('stage: panorama, scena senza draw e ripartenza', async () => {
  const { stage, p, sketch, errors } = make();
  const wide = await compileScene('export default { name: "Larga", space: "panorama", draw() {} };');
  stage.run(wide);
  sketch().setup();
  assert.deepEqual(p.callsOf('createCanvas'), [[2304, 896]]);

  const missing = { name: 'Senza', space: 'strip' };
  assert.equal(stage.run(missing), false);
  assert.equal(errors.at(-1).line, 1);
  assert.match(errors.at(-1).text, /draw/);
  assert.equal(stage.stats().running, false);

  const ok = await compileScene('export default { name: "Ok", space: "strip", draw() {} };');
  assert.equal(stage.run(ok), true);
  sketch().setup();
  assert.equal(stage.error(), null);
  assert.equal(p.removed, true, 'la vecchia istanza è stata rimossa');
});

test('stage: stop rimuove p5', async () => {
  const { stage, p, sketch } = make();
  const mod = await compileScene('export default { name: "Stop", space: "strip", draw() {} };');
  stage.run(mod);
  sketch().setup();
  stage.stop();
  assert.equal(p.removed, true);
  assert.equal(stage.stats().running, false);
});
