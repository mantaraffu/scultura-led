import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  COL_W, HEIGHT, STRIP_W, resolveLayout, spaceSize, faceRect, sourceCopies, outputCopies, panels,
} from '../shared/layout.js';

test('resolveLayout completa i valori predefiniti', () => {
  const l = resolveLayout();
  assert.deepEqual(l, {
    columnOrder: [0, 1, 2, 3], smallPanel: 'top', origin: { x: 0, y: 0 },
    faceAngles: [45, 135, 225, 315], panoramaWidth: 2304,
  });
  assert.deepEqual(resolveLayout({ origin: { y: 40 } }).origin, { x: 0, y: 40 });
});

test('resolveLayout rifiuta valori sbagliati', () => {
  assert.throws(() => resolveLayout({ columnOrder: [0, 0, 1, 2] }), /columnOrder/);
  assert.throws(() => resolveLayout({ columnOrder: [0, 1, 2, '3'] }), /columnOrder/);
  assert.throws(() => resolveLayout({ smallPanel: 'middle' }), /smallPanel/);
  assert.throws(() => resolveLayout({ origin: { x: -1 } }), /origin/);
  assert.throws(() => resolveLayout({ faceAngles: [0, 90, 180] }), /faceAngles/);
  assert.throws(() => resolveLayout({ panoramaWidth: 100 }), /panoramaWidth/);
  assert.throws(() => resolveLayout(null), /layout/);
});

test('config/layout.json è valido', () => {
  const raw = JSON.parse(readFileSync(new URL('../config/layout.json', import.meta.url), 'utf8'));
  assert.deepEqual(resolveLayout(raw), resolveLayout());
});

test('dimensioni degli spazi', () => {
  const l = resolveLayout();
  assert.deepEqual(spaceSize(l, 'strip'), { width: STRIP_W, height: HEIGHT });
  assert.deepEqual(spaceSize(l, 'panorama'), { width: 2304, height: HEIGHT });
});

test('faceRect in strip e in panorama', () => {
  const l = resolveLayout();
  assert.deepEqual(faceRect(l, 'strip', 2), { x: 256, y: 0, w: COL_W, h: HEIGHT, angle: 225 });
  assert.deepEqual([0, 1, 2, 3].map((i) => faceRect(l, 'panorama', i).x), [224, 800, 1376, 1952]);
  assert.equal(faceRect(resolveLayout({ faceAngles: [0, 90, 180, 270] }), 'panorama', 0).x, 2240);
  assert.throws(() => faceRect(l, 'strip', 4), RangeError);
});

test('sourceCopies: strip diretta, panorama in 4 finestre anche a cavallo del bordo', () => {
  const l = resolveLayout();
  assert.deepEqual(sourceCopies(l, 'strip'), [{ sx: 0, dx: 0, w: 512 }]);
  assert.deepEqual(sourceCopies(l, 'panorama'), [
    { sx: 224, dx: 0, w: 128 }, { sx: 800, dx: 128, w: 128 },
    { sx: 1376, dx: 256, w: 128 }, { sx: 1952, dx: 384, w: 128 },
  ]);
  const seam = resolveLayout({ faceAngles: [0, 90, 180, 270] });
  assert.deepEqual(sourceCopies(seam, 'panorama').slice(0, 2), [
    { sx: 2240, dx: 0, w: 64 }, { sx: 0, dx: 64, w: 64 },
  ]);
});

test('outputCopies segue columnOrder', () => {
  assert.deepEqual(outputCopies(resolveLayout({ columnOrder: [2, 0, 3, 1] })), [
    { sx: 0, dx: 256, w: 128 }, { sx: 128, dx: 0, w: 128 },
    { sx: 256, dx: 384, w: 128 }, { sx: 384, dx: 128, w: 128 },
  ]);
});

test('panels: pannello piccolo in alto o in basso', () => {
  assert.deepEqual(panels(resolveLayout()), [
    { y: 0, h: 128, small: true }, { y: 128, h: 256, small: false },
    { y: 384, h: 256, small: false }, { y: 640, h: 256, small: false },
  ]);
  assert.deepEqual(panels(resolveLayout({ smallPanel: 'bottom' })).at(-1), { y: 768, h: 128, small: true });
});
