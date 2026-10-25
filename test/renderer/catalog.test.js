import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalog } from '../../renderer/catalog.js';

test('buildCatalog: nome, autore, spazio e parametri; una scena che non si carica resta con l\'errore', async () => {
  const mods = {
    'a.js': { default: { name: 'A', author: 'Io', space: 'panorama', params: { s: { min: 0, max: 1, default: 0.5 } }, draw() {} } },
    'b.js': { default: { draw() {} } },
  };
  const load = async (f) => {
    if (f === 'rotta.js') throw new Error('sintassi');
    return mods[f];
  };
  const c = await buildCatalog(['a.js', 'b.js', 'rotta.js'], load);
  assert.deepEqual(c[0], {
    file: 'a.js', name: 'A', author: 'Io', space: 'panorama',
    params: { s: { type: 'number', label: 's', min: 0, max: 1, step: null, unit: null, default: 0.5 } }, error: null,
  });
  assert.deepEqual(c[1], { file: 'b.js', name: 'b.js', author: null, space: 'strip', params: {}, error: null });
  assert.deepEqual(c[2], { file: 'rotta.js', name: 'rotta.js', author: null, space: 'strip', params: {}, error: 'sintassi' });
});
