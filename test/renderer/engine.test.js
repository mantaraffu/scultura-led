import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveLayout } from '../../shared/layout.js';
import { createEngine, FALLBACK } from '../../renderer/engine.js';
import { fakeP5 } from '../helpers/fake-p5.js';

const quiet = { warn() {} };
const flush = () => new Promise((r) => setImmediate(r));
const data = { get: () => null, list: () => [] };

// Scena che conta setup e draw e ricorda buffer e ctx ricevuti.
function scene(extra = {}) {
  const s = {
    name: 'prova', space: 'strip', params: {}, setups: 0, draws: 0, buffer: null, ctx: null,
    setup(p, ctx) { s.setups++; s.buffer = p; s.ctx = ctx; },
    draw() { s.draws++; },
    ...extra,
  };
  return s;
}

function setup(modules, { layout = resolveLayout(), onReload } = {}) {
  const p = fakeP5();
  const load = async (file) => {
    if (!Object.hasOwn(modules, file)) throw new Error(`${file}: 404`);
    const m = modules[file];
    return typeof m === 'function' ? m() : { default: m };
  };
  const engine = createEngine({ p, layout, data, load, onReload, log: quiet });
  engine.setScenes(Object.keys(modules));
  return { p, engine };
}

test('scena strip: setup una volta, draw a ogni frame, colonne copiate secondo columnOrder', async () => {
  const a = scene();
  const { p, engine } = setup({ 'a.js': a }, { layout: resolveLayout({ columnOrder: [2, 0, 3, 1] }) });
  await engine.show('a.js');
  engine.frame(1000);
  engine.frame(3500);
  assert.equal(a.setups, 1);
  assert.equal(a.draws, 2);
  assert.equal(a.buffer.width, 512);
  assert.equal(a.ctx.time, 2.5);
  const imgs = p.callsOf('image').slice(-4);
  assert.ok(imgs.every((args) => args[0] === a.buffer));
  assert.deepEqual(imgs.map((args) => [args[5], args[1]]), [[0, 256], [128, 0], [256, 384], [384, 128]]);
  assert.equal(engine.state().scene, 'a.js');
});

test('scena panorama: buffer 2304×896 ritagliato nelle 4 finestre', async () => {
  const a = scene({ space: 'panorama' });
  const { p, engine } = setup({ 'a.js': a });
  await engine.show('a.js');
  engine.frame(0);
  assert.equal(a.buffer.width, 2304);
  const strip = p.created.find((g) => g.callsOf('image').some((args) => args[0] === a.buffer));
  assert.deepEqual(strip.callsOf('image').map((args) => args[5]), [224, 800, 1376, 1952]);
  assert.ok(p.callsOf('image').slice(-4).every((args) => args[0] === strip));
});

test('webgl: true crea il buffer in modalità WEBGL', async () => {
  const a = scene({ webgl: true });
  const { engine } = setup({ 'a.js': a });
  await engine.show('a.js');
  assert.equal(a.buffer.mode, 'webgl');
});

test('eccezione in draw: errore registrato, scena successiva', async () => {
  const a = scene({ draw() { throw new Error('rotta'); } });
  const b = scene();
  const { engine } = setup({ 'a.js': a, 'b.js': b });
  await engine.show('a.js');
  engine.frame(0);
  await flush();
  assert.equal(engine.state().scene, 'b.js');
  assert.equal(a.buffer.removed, true);
  const { errors } = engine.heartbeat(0);
  assert.equal(errors[0].scene, 'a.js');
  assert.match(errors[0].message, /rotta/);
  engine.frame(16);
  assert.equal(b.draws, 1);
});

test('setup che lancia o modulo senza draw: avanti; se sono tutte rotte, riserva', async () => {
  const a = scene({ setup() { throw new Error('setup rotto'); } });
  const { engine } = setup({ 'a.js': a, 'b.js': { name: 'senza draw' } });
  await engine.show('a.js');
  await flush();
  assert.equal(engine.state().scene, FALLBACK);
  assert.deepEqual(engine.heartbeat(0).errors.map((e) => e.scene), ['a.js', 'b.js']);
});

test('fps sotto 30 per 10 s (dopo 2 s di tolleranza) → scena successiva', async () => {
  const a = scene();
  const b = scene();
  const { engine } = setup({ 'a.js': a, 'b.js': b });
  await engine.show('a.js');
  for (let t = 0; t < 12000; t += 50) engine.frame(t);
  assert.equal(engine.state().scene, 'a.js');
  engine.frame(12000);
  await flush();
  assert.equal(engine.state().scene, 'b.js');
  assert.match(engine.heartbeat(12000).errors[0].message, /fps/);
});

test('frame alternati da 33 e 50 ms (~24 fps): la scena viene saltata', async () => {
  const { engine } = setup({ 'a.js': scene(), 'b.js': scene() });
  await engine.show('a.js');
  let t = 0;
  for (let i = 0; t < 13000 && engine.state().scene === 'a.js'; i++) {
    engine.frame(t);
    t += i % 2 === 0 ? 33 : 50;
    await flush();
  }
  assert.equal(engine.state().scene, 'b.js');
  assert.ok(t < 13000);
});

test('frame ogni 16 ms per 20 s: nessun salto', async () => {
  const { engine } = setup({ 'a.js': scene(), 'b.js': scene() });
  await engine.show('a.js');
  for (let t = 0; t < 20000; t += 16) engine.frame(t);
  await flush();
  assert.equal(engine.state().scene, 'a.js');
});

test('heartbeat: fps misurati sull\'ultimo secondo, 0 se il disegno si ferma', async () => {
  const { engine } = setup({ 'a.js': scene() });
  await engine.show('a.js');
  let t = 0;
  for (; t <= 1000; t += 16) engine.frame(t);
  const fps = engine.heartbeat(t).fps;
  assert.ok(fps >= 59 && fps <= 63, `fps ${fps}`);
  assert.equal(engine.heartbeat(t + 5000).fps, 0);
});

test('frameError: errori di fila contati, una sola voce per messaggio uguale; un frame riuscito azzera', async () => {
  const { engine } = setup({ 'a.js': scene() });
  await engine.show('a.js');
  assert.deepEqual(engine.heartbeat(0).frameErrors, { count: 0, message: null });
  engine.frameError(new Error('boom'));
  engine.frameError(new Error('boom'));
  let hb = engine.heartbeat(0);
  assert.deepEqual(hb.frameErrors, { count: 2, message: 'boom' });
  assert.equal(hb.errors.filter((e) => e.scene === 'frame').length, 1);
  engine.frame(0);
  hb = engine.heartbeat(0);
  assert.equal(hb.frameErrors.count, 0);
  assert.equal(hb.frameErrors.message, null);
});

test('release di un buffer WEBGL perde il contesto', async () => {
  const { p, engine } = setup({ 'a.js': scene(), 'b.js': scene() });
  let lost = false;
  const create = p.createGraphics;
  p.createGraphics = (...args) => {
    const g = create(...args);
    g.drawingContext = { getExtension: (n) => (n === 'WEBGL_lose_context' ? { loseContext() { lost = true; } } : null) };
    return g;
  };
  await engine.show('a.js');
  engine.frame(0);
  await engine.show('b.js');
  engine.frame(100);
  assert.equal(lost, false);
  engine.frame(2200);
  assert.equal(lost, true);
});

test('createGraphics della striscia che lancia: il buffer panorama viene rilasciato, avanti', async () => {
  const pano = scene({ space: 'panorama' });
  const { p, engine } = setup({ 'a.js': pano, 'b.js': scene() });
  const create = p.createGraphics;
  let calls = 0;
  const made = [];
  p.createGraphics = (...args) => {
    if (++calls === 2) throw new Error('niente memoria');
    const g = create(...args);
    made.push(g);
    return g;
  };
  await engine.show('a.js');
  await flush();
  assert.equal(made[0].removed, true);
  assert.equal(pano.setups, 0);
  assert.equal(engine.state().scene, 'b.js');
  assert.equal(engine.heartbeat(0).errors[0].scene, 'a.js');
});

test('dissolvenza di 2 s: la precedente disegna ancora, poi viene liberata', async () => {
  const a = scene();
  const b = scene();
  const { p, engine } = setup({ 'a.js': a, 'b.js': b });
  await engine.show('a.js');
  engine.frame(0);
  await engine.show('b.js');
  engine.frame(100);
  assert.equal(a.draws, 2);
  assert.equal(b.draws, 1);
  assert.equal(engine.state().previous, 'a.js');
  const mix = p.created[0];
  assert.ok(mix.callsOf('tint').length > 0);
  engine.frame(2200);
  assert.equal(a.draws, 2);
  assert.equal(a.buffer.removed, true);
  assert.equal(engine.state().previous, null);
});

test('remove() di p5 che lancia: il buffer si libera a mano e il ciclo non si ferma', async () => {
  const { p, engine } = setup({ 'a.js': scene(), 'b.js': scene() });
  p._elements = [];
  const canvases = [];
  const create = p.createGraphics;
  p.createGraphics = (...args) => {
    const g = create(...args);
    g.remove = () => { throw new TypeError('p5 1.11.13'); };
    const c = { removed: false, remove() { c.removed = true; } };
    g.canvas = c;
    canvases.push(c);
    p._elements.push(g);
    return g;
  };
  await engine.show('a.js');
  engine.frame(0);
  const old = p._elements.slice();
  await engine.show('b.js');
  engine.frame(100);
  assert.doesNotThrow(() => engine.frame(2200));
  assert.ok(canvases.some((c) => c.removed));
  assert.ok(old.every((g) => !p._elements.includes(g)));
});

test('caricamenti sovrapposti: vince l\'ultimo', async () => {
  const a = scene();
  const b = scene();
  const slow = () => new Promise((r) => setTimeout(() => r({ default: a }), 20));
  const { engine } = setup({ 'a.js': slow, 'b.js': b });
  const first = engine.show('a.js');
  await engine.show('b.js');
  await first;
  assert.equal(engine.state().scene, 'b.js');
  assert.equal(a.setups, 0);
});

test('comandi: blackout, luminosità, pattern, parametri, scena, reload', async () => {
  const a = scene({ params: { speed: { min: 0, max: 2, default: 1 } } });
  let reloads = 0;
  const { p, engine } = setup({ 'a.js': a }, { onReload: () => { reloads++; } });
  await engine.command({ command: 'scene', name: 'a.js', params: { speed: 1.5 } });
  assert.equal(a.ctx.params.speed, 1.5);

  engine.command({ command: 'softBlackout', value: true });
  const before = p.callsOf('image').length;
  engine.frame(0);
  assert.equal(p.callsOf('image').length, before);
  assert.equal(a.draws, 0);
  engine.command({ command: 'softBlackout', value: false });

  engine.command({ command: 'softBrightness', value: 0.25 });
  engine.frame(16);
  assert.deepEqual(p.callsOf('fill').at(-1), [0, 191.25]);
  assert.deepEqual(p.callsOf('rect').at(-1), [0, 0, 512, 896]);
  engine.command({ command: 'softBrightness', value: 7 });
  assert.equal(engine.state().brightness, 1);

  engine.command({ command: 'testPattern', name: 'columns' });
  const draws = a.draws;
  engine.frame(32);
  assert.equal(a.draws, draws);
  assert.equal(engine.state().testPattern, 'columns');
  engine.command({ command: 'testPattern', name: 'boh' });
  assert.equal(engine.state().testPattern, null);

  engine.command({ command: 'params', params: { speed: 9 } });
  assert.equal(a.ctx.params.speed, 2);

  engine.command({ command: 'reload' });
  assert.equal(reloads, 1);
  engine.command({ command: 'sconosciuto' });
  engine.command(null);
});

test('heartbeat: fps, scena e al massimo 20 errori', async () => {
  const bad = scene({ draw() { throw new Error('x'); } });
  const { engine } = setup({ 'a.js': bad });
  for (let i = 0; i < 25; i++) {
    await engine.command({ command: 'scene', name: 'a.js' });
    engine.frame(i * 16);
    await flush();
  }
  const hb = engine.heartbeat(24 * 16);
  assert.equal(hb.type, 'heartbeat');
  assert.equal(hb.fps, 25);
  assert.equal(hb.scene, FALLBACK);
  assert.equal(hb.errors.length, 20);
  assert.equal(hb.blackout, false);
  assert.equal(hb.brightness, 1);
});
