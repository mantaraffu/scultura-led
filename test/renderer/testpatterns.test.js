import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveLayout } from '../../shared/layout.js';
import { makeContext } from '../../renderer/context.js';
import { patterns } from '../../renderer/testpatterns.js';
import fallback from '../../renderer/fallback.js';
import { fakeP5 } from '../helpers/fake-p5.js';

test('ci sono i 4 pattern e disegnano qualcosa', () => {
  assert.deepEqual(Object.keys(patterns).sort(), ['columns', 'gradient', 'panels', 'white']);
  for (const [name, draw] of Object.entries(patterns)) {
    const g = fakeP5();
    draw(g, resolveLayout());
    assert.ok(g.calls.length > 0, name);
  }
});

test('columns: una tinta piena per faccia', () => {
  const g = fakeP5();
  patterns.columns(g, resolveLayout());
  const full = g.callsOf('rect').filter(([, y, w, h]) => y === 0 && w === 128 && h === 896);
  assert.deepEqual(full.map(([x]) => x), [0, 128, 256, 384]);
});

test('panels: il pannello piccolo pieno in alto o in basso', () => {
  const smallRects = (smallPanel) => {
    const g = fakeP5();
    patterns.panels(g, resolveLayout({ smallPanel }));
    return g.callsOf('rect').filter(([, , w, h]) => w === 128 && h === 128);
  };
  assert.deepEqual(smallRects('top').map(([x, y]) => [x, y]), [[0, 0], [128, 0], [256, 0], [384, 0]]);
  assert.deepEqual(smallRects('bottom').map(([x, y]) => [x, y]), [[0, 768], [128, 768], [256, 768], [384, 768]]);
});

test('gradient: dal nero al bianco in 28 gradini', () => {
  const g = fakeP5();
  patterns.gradient(g, resolveLayout());
  const fills = g.callsOf('fill').map(([v]) => v);
  assert.equal(fills.length, 28);
  assert.equal(fills[0], 0);
  assert.equal(fills.at(-1), 255);
});

test('la scena di riserva rispetta l\'API e disegna senza dati', () => {
  assert.equal(typeof fallback.name, 'string');
  assert.equal(fallback.space, 'strip');
  assert.deepEqual(fallback.metrics, []);
  const p = fakeP5();
  const ctx = makeContext({ p, layout: resolveLayout() });
  fallback.setup(p, ctx);
  for (const t of [0, 1, 59.5, 3600]) {
    ctx.time = t;
    fallback.draw(p, ctx, null);
  }
  assert.ok(p.callsOf('rect').length > 0);
});
