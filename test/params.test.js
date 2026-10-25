import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeParams, resolveParams } from '../shared/params.js';
import { resolveParams as fromContext } from '../renderer/context.js';

test('formato attuale (min, max, default): number con label uguale alla chiave', () => {
  assert.deepEqual(normalizeParams({ pulse: { min: 0, max: 1, default: 0.3 } }), {
    pulse: { type: 'number', label: 'pulse', min: 0, max: 1, step: null, unit: null, default: 0.3 },
  });
});

test('tipi espliciti e dedotti', () => {
  const n = normalizeParams({
    speed: { type: 'number', label: 'Velocità', min: 0, max: 2, step: 0.1, default: 1, unit: '×' },
    tint: { type: 'color', label: 'Colore', default: '#FF7800' },
    rain: { label: 'Pioggia', default: false },
    mode: { type: 'choice', label: 'Modo', options: ['onde', 'punti'], default: 'onde' },
    word: { default: 'ciao' },
  });
  assert.deepEqual(n.speed, { type: 'number', label: 'Velocità', min: 0, max: 2, step: 0.1, unit: '×', default: 1 });
  assert.deepEqual(n.tint, { type: 'color', label: 'Colore', default: '#ff7800' });
  assert.deepEqual(n.rain, { type: 'boolean', label: 'Pioggia', default: false });
  assert.deepEqual(n.mode, { type: 'choice', label: 'Modo', options: ['onde', 'punti'], default: 'onde' });
  assert.deepEqual(n.word, { type: 'text', label: 'word', default: 'ciao' });
});

test('voci senza senso scartate; default riportati nei limiti', () => {
  assert.deepEqual(normalizeParams(null), {});
  assert.deepEqual(normalizeParams([1]), {});
  const n = normalizeParams({
    a: 3, b: { type: 'choice', options: [] }, c: { min: 0, max: 1, default: 5 }, d: { type: 'color', default: 'rosso' }, e: { min: 2, max: 1 },
  });
  assert.deepEqual(Object.keys(n), ['c', 'd']);
  assert.equal(n.c.default, 1);
  assert.equal(n.d.default, '#ffffff');
});

test('resolveParams: valori validati per tipo, chiavi sconosciute scartate, mancanti = default', () => {
  const defs = {
    speed: { min: 0, max: 2, step: 0.5, default: 1 },
    tint: { type: 'color', default: '#000000' },
    rain: { default: false },
    mode: { type: 'choice', options: ['a', 'b'], default: 'a' },
  };
  assert.deepEqual(resolveParams(defs, { speed: 1.3, tint: '#ABCDEF', rain: true, mode: 'b', other: 1 }), { speed: 1.5, tint: '#abcdef', rain: true, mode: 'b' });
  assert.deepEqual(resolveParams(defs, { speed: 9, tint: 'blu', rain: 'sì', mode: 'c' }), { speed: 2, tint: '#000000', rain: false, mode: 'a' });
  assert.deepEqual(resolveParams(defs), { speed: 1, tint: '#000000', rain: false, mode: 'a' });
  assert.equal(resolveParams({ x: { min: 0, max: 1, step: 0.1, default: 0 } }, { x: 0.3 }).x, 0.3);
});

test('renderer/context.js usa la stessa resolveParams', () => {
  assert.equal(fromContext, resolveParams);
});
