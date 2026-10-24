import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGuard, createRotation } from '../../renderer/guard.js';

test('guard: salta dopo 10 s sotto i 30 fps, dopo 2 s di tolleranza', () => {
  const g = createGuard();
  for (let t = 0; t < 12000; t += 100) assert.equal(g.sample(t, 20), false, `t=${t}`);
  assert.equal(g.sample(12000, 20), true);
});

test('guard: un ritorno sopra soglia azzera il conteggio', () => {
  const g = createGuard();
  g.sample(0, 20);
  g.sample(5000, 20);
  g.sample(9000, 60);
  assert.equal(g.sample(14000, 20), false);
  assert.equal(g.sample(24000, 20), true);
});

test('guard: reset riapre la tolleranza', () => {
  const g = createGuard();
  g.sample(0, 20);
  g.sample(2000, 20);
  g.reset();
  assert.equal(g.sample(20000, 20), false);
  assert.equal(g.sample(21000, 20), false);
  assert.equal(g.sample(22000, 20), false);
  assert.equal(g.sample(32000, 20), true);
});

test('guard: fps buoni non saltano mai', () => {
  const g = createGuard();
  for (let t = 0; t <= 60000; t += 500) assert.equal(g.sample(t, 59), false);
});

test('rotazione: ciclo, scene rotte saltate, null se tutte rotte', () => {
  const rot = createRotation(['a.js', 'b.js', 'c.js']);
  assert.equal(rot.current(), null);
  assert.equal(rot.next(), 'a.js');
  assert.equal(rot.next(), 'b.js');
  rot.markBroken('c.js');
  assert.equal(rot.next(), 'a.js');
  rot.markBroken('a.js');
  rot.markBroken('b.js');
  assert.equal(rot.next(), null);
  assert.equal(createRotation([]).next(), null);
});

test('rotazione: select riabilita una scena rotta', () => {
  const rot = createRotation(['a.js', 'b.js']);
  rot.markBroken('b.js');
  assert.equal(rot.select('b.js'), true);
  assert.equal(rot.isBroken('b.js'), false);
  assert.equal(rot.current(), 'b.js');
  assert.equal(rot.next(), 'a.js');
  assert.equal(rot.select('z.js'), false);
});

test('rotazione: setList mantiene la posizione e dimentica le scene sparite', () => {
  const rot = createRotation(['a.js', 'b.js']);
  rot.select('b.js');
  rot.markBroken('a.js');
  rot.setList(['x.js', 'b.js', 'c.js']);
  assert.equal(rot.current(), 'b.js');
  assert.equal(rot.next(), 'c.js');
  rot.setList(['a.js']);
  assert.equal(rot.isBroken('a.js'), false);
  assert.equal(rot.current(), null);
  assert.equal(rot.next(), 'a.js');
});
