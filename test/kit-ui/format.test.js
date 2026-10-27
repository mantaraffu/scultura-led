import './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatNumber, sparkline } from '../../kit/panels/data.js';
import { formatClock } from '../../kit/panels/time.js';
import { slugify } from '../../kit/app.js';

test('formato: numeri, unità e valori mancanti', () => {
  assert.equal(formatNumber(20), '20');
  assert.equal(formatNumber(20.44), '20.4');
  assert.equal(formatNumber(null), '—');
  assert.equal(formatNumber(undefined), '—');
  assert.equal(formatNumber(NaN), '—');
});

test('formato: sparkline vuota o con due punti', () => {
  assert.equal(sparkline([]), '');
  assert.equal(sparkline([{ ts: 1, value: 2 }]), '');
  const line = sparkline([{ ts: 2, value: 10 }, { ts: 1, value: 0 }, { ts: 3, value: 5 }]);
  assert.equal(line.split(' ').length, 3);
  assert.match(line, /^0\.0,/);
});

test('formato: orologio e nome del file', () => {
  assert.match(formatClock(Date.parse('2026-10-27T14:32:00Z')), /^\d{2}:\d{2}$/);
  assert.equal(slugify('Città di Notte!'), 'citta-di-notte');
  assert.equal(slugify(''), 'scena');
  assert.equal(slugify('  ...  '), 'scena');
});
