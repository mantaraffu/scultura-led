import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { resolveLayout, spaceSize } from '../shared/layout.js';
import { makeContext, resolveParams } from '../renderer/context.js';
import { fakeP5 } from './helpers/fake-p5.js';

const dir = new URL('../scenes/', import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith('.js') && !f.startsWith('.') && !f.startsWith('_'));
const sample = { value: 20, norm: 0.5, unit: '°C', stale: false, ageMinutes: 1, trend: null, history: [] };

globalThis.osserva = () => {};

test('c\'è almeno una scena', () => assert.ok(files.length > 0));

test('osserva() è disponibile anche senza kit e non lancia', () => {
  assert.doesNotThrow(() => globalThis.osserva('prova', 1));
});

function provaScena(scene) {
  assert.equal(typeof scene.name, 'string');
  assert.equal(typeof scene.draw, 'function');
  assert.ok(['strip', 'panorama', undefined].includes(scene.space));
  assert.ok(Array.isArray(scene.metrics));
  const layout = resolveLayout();
  const space = scene.space ?? 'strip';
  const p = fakeP5(spaceSize(layout, space).width);
  const ctx = makeContext({ p, layout, space, params: resolveParams(scene.params) });
  scene.setup?.(p, ctx);
  for (const t of [0, 1.5, 30, 3600]) {
    ctx.time = t;
    scene.draw(p, ctx, { get: () => sample, list: () => scene.metrics });
    scene.draw(p, ctx, { get: () => null, list: () => [] });
  }
}

for (const file of files) {
  test(`${file}: rispetta l'API e disegna con e senza dati`, async () => {
    const { default: scene } = await import(new URL(file, dir));
    provaScena(scene);
  });
}

// La scena che il kit mette in mano allo studente deve girare sull'opera così com'è:
// stesso contratto, stesso finto p5, stesso ctx. È il giro completo kit → scenes/.
test('il modello del kit gira anche sull\'opera', async () => {
  const { TEMPLATE_SOURCE } = await import('../kit/template.js');
  const mod = await import(`data:text/javascript;charset=utf-8,${encodeURIComponent(TEMPLATE_SOURCE)}`);
  provaScena(mod.default);
});
