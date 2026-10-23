import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, createReplay } from '../../server/sources/replay.js';

const csv = `ts,sensor,metric,value
2026-10-22T10:00:00Z,P04,pm10,5
2026-10-22T10:10:00Z,P04,pm10,7
2026-10-22T10:20:00Z,P04,pm10,9
`;

test('parseCsv legge e ordina le righe', () => {
  const rows = parseCsv(csv);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], { ts: Date.parse('2026-10-22T10:00:00Z'), sensor: 'P04', metric: 'pm10', value: 5 });
});

test('replay emette le righe al ritmo compresso e poi ricomincia', async () => {
  let t = Date.parse('2026-10-23T09:00:00Z');
  const replay = createReplay({ rows: parseCsv(csv), speed: 60, now: () => t });

  const first = await replay.poll(); // 0 s: solo la prima riga
  assert.deepEqual(first.map((r) => r.value), [5]);
  assert.equal(first[0].ts, '2026-10-23T09:00:00.000Z');
  assert.equal(first[0].source, 'replay');

  t += 10_000; // 10 s × 60 = 10 min originali
  assert.deepEqual((await replay.poll()).map((r) => r.value), [7]);

  t += 10_000;
  assert.deepEqual((await replay.poll()).map((r) => r.value), [9]);

  t += 10_000; // file finito: ricomincia
  assert.deepEqual((await replay.poll()).map((r) => r.value), [5]);
});
