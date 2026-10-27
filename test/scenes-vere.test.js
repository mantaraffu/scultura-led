import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBed, stepBed } from '../scenes/sedimenti.js';
import { judgement, trendOf, wrapText, fitSize } from '../scenes/didascalia.js';
import { noise3, tangential } from '../scenes/correnti.js';

test('sedimenti: il deposito non supera mai l\'altezza della faccia, anche dopo ore', () => {
  const bed = createBed(8, 56);
  for (let i = 0; i < 3600 * 20; i++) {
    stepBed(bed, 0.05, 20, 1);
    for (const stack of bed.stacks) assert.ok(stack.length <= 56, `pila di ${stack.length}`);
  }
  assert.ok(bed.falling.length <= 40);
  assert.ok(bed.stacks.some((s) => s.length > 0));
});

test('sedimenti: più forme al secondo, deposito più alto', () => {
  const run = (rate) => {
    const bed = createBed(8, 56);
    for (let i = 0; i < 200; i++) stepBed(bed, 0.05, rate, 1);
    return bed.stacks.reduce((sum, s) => sum + s.length, 0);
  };
  assert.ok(run(4) > run(0.5));
  assert.equal(run(0), 0);
});

test('didascalia: giudizio dai valori normalizzati, ai bordi compresi', () => {
  const topic = { words: ['a', 'b', 'c', 'd', 'e'] };
  assert.equal(judgement(topic, 0), 'a');
  assert.equal(judgement(topic, 0.5), 'c');
  assert.equal(judgement(topic, 1), 'e');
});

test('didascalia: tendenza dell\'ultima mezz\'ora', () => {
  const now = Date.parse('2026-10-27T12:00:00Z');
  const h = (values) => values.map(([min, value]) => ({ ts: now - min * 60000, value }));
  assert.equal(trendOf(h([[30, 10], [25, 10], [5, 12], [0, 12]]), 0.5), 'in aumento');
  assert.equal(trendOf(h([[30, 12], [5, 10], [0, 10]]), 0.5), 'in calo');
  assert.equal(trendOf(h([[30, 10], [0, 10.2]]), 0.5), 'stabile');
  assert.equal(trendOf(h([[5, 10], [0, 12]]), 0.5), null);
  assert.equal(trendOf([], 0.5), null);
  assert.equal(trendOf(undefined, 0.5), null);
});

test('didascalia: a capo per parole entro la larghezza stimata', () => {
  const lines = wrapText('Quanta acqua invisibile, in vapore, c\'è nell\'aria.', 13, 112);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(l.length <= Math.floor(112 / (13 * 0.58)) || !l.includes(' '), l);
  assert.equal(lines.join(' '), 'Quanta acqua invisibile, in vapore, c\'è nell\'aria.');
});

test('correnti: rumore tra 0 e 1 e senza cuciture attorno alla scultura', () => {
  for (let i = 0; i < 200; i++) {
    const v = noise3(i * 0.37, i * 0.11, i * 0.05, 13);
    assert.ok(v >= 0 && v <= 1);
  }
  assert.ok(Math.abs(noise3(0, 2.3, 0.4, 13) - noise3(13, 2.3, 0.4, 13)) < 1e-9);
});

test('correnti: il vento sfiora le facce di lato e non quella che lo riceve di fronte', () => {
  const W = 2304;
  // Vento da 0°: la faccia a 0° lo riceve di fronte, quelle a 90° e 270° di lato, in versi opposti.
  assert.ok(Math.abs(tangential(0, W, 1, 0)) < 1e-9);
  assert.ok(tangential(W / 4, W, 1, 0) > 0.99);
  assert.ok(tangential((3 * W) / 4, W, 1, 0) < -0.99);
});

test('didascalia: una parola troppo lunga rimpicciolisce il testo, una corta no', () => {
  assert.equal(fitSize('caldo', 24, 112), 24);
  const size = fitSize('TEMPERATURA', 18, 112, true);
  assert.ok(size < 18);
  assert.ok('TEMPERATURA'.length * size * 0.58 * 1.2 <= 112 + 1e-9);
});
