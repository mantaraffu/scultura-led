import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSource } from '../../server/sources/index.js';

const metrics = { pm10: { unit: 'µg/m³', min: 0, max: 100 } };

test('simulator e replay', async () => {
  const root = mkdtempSync(join(tmpdir(), 'src-'));
  try {
    const configDir = join(root, 'config');
    writeFileSync(join(root, 'r.csv'), 'ts,sensor,metric,value\n2026-10-22T10:00:00Z,P04,pm10,5\n');
    assert.equal(createSource({ type: 'simulator', sensors: ['A'] }, { metrics, configDir }).name, 'simulator');
    const replay = createSource({ type: 'replay', file: 'r.csv', speed: 60 }, { metrics, configDir });
    assert.equal((await replay.poll()).length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('widata senza credenziali: errore che nomina il file', () => {
  assert.throws(
    () => createSource({ type: 'widata', credentials: 'widata.json', metricMap: {} }, { metrics, configDir: '/non/esiste' }),
    /\/non\/esiste\/widata\.json/);
});

test('tipo sconosciuto: errore', () => {
  assert.throws(() => createSource({ type: 'mqtt' }, { metrics, configDir: '.' }), /mqtt/);
});
