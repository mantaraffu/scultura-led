import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveLayout } from '../../shared/layout.js';
import { makeContext, resolveParams } from '../../renderer/context.js';
import { fakeP5 } from '../helpers/fake-p5.js';

const layout = resolveLayout();

test('strip: dimensioni, wrapX e colonne', () => {
  const ctx = makeContext({ p: fakeP5(), layout });
  assert.equal(ctx.space, 'strip');
  assert.equal(ctx.width, 512);
  assert.equal(ctx.height, 896);
  assert.equal(ctx.time, 0);
  assert.equal(ctx.brightness, 1);
  assert.deepEqual([ctx.wrapX(-1), ctx.wrapX(512), ctx.wrapX(1030), ctx.wrapX(5)], [511, 0, 6, 5]);
  assert.deepEqual(ctx.column(1), { x: 128, y: 0, w: 128, h: 896, angle: 135 });
  assert.throws(() => ctx.column(4), RangeError);
});

test('panorama: larghezza e finestre', () => {
  const ctx = makeContext({ p: fakeP5(2304), layout, space: 'panorama' });
  assert.equal(ctx.width, 2304);
  assert.equal(ctx.wrapX(2305), 1);
  assert.deepEqual(ctx.column(3), { x: 1952, y: 0, w: 128, h: 896, angle: 315 });
});

test('wrap esegue fn tre volte traslata di −width, 0, +width', () => {
  const p = fakeP5();
  const ctx = makeContext({ p, layout });
  const seen = [];
  ctx.wrap((dx) => seen.push(dx));
  assert.deepEqual(seen, [-512, 0, 512]);
  assert.deepEqual(p.callsOf('translate'), [[-512, 0], [0, 0], [512, 0]]);
  assert.equal(p.callsOf('push').length, 3);
  assert.equal(p.callsOf('pop').length, 3);
});

test('wrap chiude push/pop anche se fn lancia', () => {
  const p = fakeP5();
  const ctx = makeContext({ p, layout });
  assert.throws(() => ctx.wrap(() => { throw new Error('boom'); }), /boom/);
  assert.equal(p.callsOf('push').length, p.callsOf('pop').length);
});

test('resolveParams: default, limiti, tipi, chiavi ignote', () => {
  const defs = { speed: { min: 0, max: 2, default: 1 }, mirror: { default: false }, mode: { default: 'a' } };
  assert.deepEqual(resolveParams(defs), { speed: 1, mirror: false, mode: 'a' });
  assert.deepEqual(resolveParams(defs, { speed: 5, mirror: true, mode: 3, other: 1 }), { speed: 2, mirror: true, mode: 'a' });
  assert.deepEqual(resolveParams(defs, { speed: -1 }).speed, 0);
  assert.deepEqual(resolveParams(defs, { speed: 'veloce' }).speed, 1);
  assert.deepEqual(resolveParams(undefined, { a: 1 }), {});
});
