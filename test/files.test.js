import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeJsonAtomic } from '../server/files.js';

test('writeJsonAtomic: JSON leggibile, cartella creata, permessi, nessun file temporaneo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'files-'));
  try {
    const file = join(dir, 'sub', 'a.json');
    writeJsonAtomic(file, { a: 1 });
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 1 });
    writeJsonAtomic(file, { a: 2 }, { mode: 0o600 });
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 2 });
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(join(dir, 'sub')), ['a.json']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('writeJsonAtomic: se la scrittura fallisce il file di prima resta intatto', () => {
  const dir = mkdtempSync(join(tmpdir(), 'files-'));
  try {
    const file = join(dir, 'a.json');
    writeJsonAtomic(file, { a: 1 });
    assert.throws(() => writeJsonAtomic(file, { b: 1n }), /BigInt/);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 1 });
    assert.deepEqual(readdirSync(dir), ['a.json']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
