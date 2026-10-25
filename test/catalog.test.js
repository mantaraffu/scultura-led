import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeCatalog } from '../server/catalog.js';

test('sanitizeCatalog: solo voci con un file .js, testi accorciati, parametri normalizzati', () => {
  const c = sanitizeCatalog([
    { file: 'a.js', name: 'A'.repeat(300), params: { s: { default: 1 } }, space: 'x' },
    { file: '../x.js' },
    'boh',
    { file: 'b.js', error: 'e' },
  ]);
  assert.equal(c.length, 2);
  assert.equal(c[0].name.length, 200);
  assert.equal(c[0].space, 'strip');
  assert.equal(c[0].params.s.type, 'number');
  assert.deepEqual(c[1], { file: 'b.js', name: 'b.js', author: null, space: 'strip', params: {}, error: 'e' });
  assert.deepEqual(sanitizeCatalog(null), []);
});
