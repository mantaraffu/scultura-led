import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verdict } from '../../server/tools/soak.js';

const sample = (changes, o = {}) => ({ changes, canvases: 3, heapMB: 40, fps: 60, frameErrors: 0, errors: 0, ...o });

test('valori stabili: prova superata', () => {
  assert.deepEqual(verdict([sample(0), sample(500, { heapMB: 55 }), sample(1000, { canvases: 5, heapMB: 45 })]), { ok: true, problems: [] });
});

test('canvas e memoria in crescita, renderer fermo, frame in errore: problemi elencati', () => {
  const { ok, problems } = verdict([
    sample(0),
    sample(500, { fps: 0 }),
    sample(1000, { canvases: 9, heapMB: 130, frameErrors: 4 }),
  ]);
  assert.equal(ok, false);
  assert.equal(problems.length, 4);
  assert.match(problems.join('\n'), /canvas.*3 → 9/);
  assert.match(problems.join('\n'), /memoria.*40 → 130 MB/);
  assert.match(problems.join('\n'), /fps 0/);
  assert.match(problems.join('\n'), /frame/);
});

test('meno di due campioni: non giudicabile', () => {
  assert.deepEqual(verdict([sample(0)]), { ok: false, problems: ['meno di due campioni'] });
});

test('fps assente (null): ignorato', () => {
  assert.deepEqual(verdict([sample(0), sample(500, { fps: null })]), { ok: true, problems: [] });
});

test('heartbeat vecchio: problema', () => {
  const { ok, problems } = verdict([sample(0, { heartbeatAgeS: 1 }), sample(500, { heartbeatAgeS: 40 })]);
  assert.equal(ok, false);
  assert.match(problems.join('\n'), /heartbeat.*500 cambi/);
});

test('canvas non numerico: problema', () => {
  const { ok } = verdict([sample(0), sample(500, { canvases: undefined })]);
  assert.equal(ok, false);
});
