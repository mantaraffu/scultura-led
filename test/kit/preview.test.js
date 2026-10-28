import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPreview, columnRect, drawColumn, FRAME_MS } from '../../kit/preview.js';
import { resolveLayout, sourceCopies, COL_W, STRIP_W, HEIGHT } from '#shared/layout.js';

const layout = resolveLayout({});

// Tela finta: segna le chiamate a drawImage, niente canvas vero (in Node non c'è).
function fakeCanvas() {
  const calls = [];
  return {
    width: 0,
    height: 0,
    calls,
    getContext: () => ({ drawImage: (...args) => calls.push(args) }),
  };
}

function make(space, opts = {}) {
  const canvas = fakeCanvas();
  const source = { width: space === 'panorama' ? layout.panoramaWidth : STRIP_W, height: HEIGHT };
  const preview = createPreview({
    layout, space, makeCanvas: () => canvas, getSource: () => source, ...opts,
  });
  return { preview, canvas, source };
}

test('anteprima: la striscia è 512×896 e si compone come nell\'opera', () => {
  const { preview, canvas, source } = make('strip');
  assert.equal(canvas.width, STRIP_W);
  assert.equal(canvas.height, HEIGHT);
  preview.draw();
  assert.equal(canvas.calls.length, 1);
  assert.deepEqual(canvas.calls[0], [source, 0, 0, STRIP_W, HEIGHT, 0, 0, STRIP_W, HEIGHT]);
});

test('anteprima: in panorama ritaglia le quattro finestre come sourceCopies', () => {
  const { preview, canvas, source } = make('panorama');
  preview.draw();
  const attese = sourceCopies(layout, 'panorama');
  assert.equal(canvas.calls.length, attese.length);
  assert.ok(attese.length >= 4);
  canvas.calls.forEach((call, i) => {
    const c = attese[i];
    assert.deepEqual(call, [source, c.sx, 0, c.w, HEIGHT, c.dx, 0, c.w, HEIGHT]);
  });
  // le quattro facce coprono tutta la striscia, senza buchi
  assert.equal(attese.reduce((tot, c) => tot + c.w, 0), STRIP_W);
});

test('anteprima: avvisa chi guarda e non supera i 30 fotogrammi al secondo', () => {
  let orologio = 0;
  const pending = [];
  const { preview, canvas } = make('strip', {
    now: () => orologio,
    raf: (fn) => { pending.push(fn); return pending.length; },
    cancel: () => {},
  });
  const visti = [];
  const basta = preview.subscribe((strip) => visti.push(strip));
  preview.start();
  const giro = () => { const fn = pending.pop(); if (fn) fn(); };

  giro();
  assert.equal(visti.length, 1, 'il primo giro disegna subito');
  orologio += 5;
  giro();
  assert.equal(visti.length, 1, '5 ms dopo non si ridisegna');
  orologio += FRAME_MS;
  giro();
  assert.equal(visti.length, 2);
  assert.equal(visti[0], canvas);

  basta();
  orologio += 1000;
  giro();
  assert.equal(visti.length, 2, 'chi si disiscrive non viene più chiamato');

  preview.stop();
  assert.equal(preview.running, false);
});

test('anteprima: un osservatore che si rompe non ferma gli altri', () => {
  const { preview } = make('strip');
  const visti = [];
  preview.subscribe(() => { throw new Error('rotto'); });
  preview.subscribe(() => visti.push(1));
  preview.draw();
  assert.equal(visti.length, 1);
});

test('anteprima: il ritaglio di ogni faccia è una colonna da 128', () => {
  assert.deepEqual(columnRect(0), { x: 0, y: 0, w: COL_W, h: HEIGHT });
  assert.deepEqual(columnRect(3), { x: 3 * COL_W, y: 0, w: COL_W, h: HEIGHT });

  const chiamate = [];
  const g = { drawImage: (...a) => chiamate.push(a) };
  const strip = { width: STRIP_W, height: HEIGHT };
  assert.equal(drawColumn(g, strip, 2), true);
  assert.deepEqual(chiamate[0], [strip, 2 * COL_W, 0, COL_W, HEIGHT, 0, 0, COL_W, HEIGHT]);
  assert.equal(drawColumn(null, strip, 0), false, 'senza contesto 2d non si schianta');
});
