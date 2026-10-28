import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { serveStatic } from '../server/static.js';

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'static-'));
  mkdirSync(join(root, 'pub'));
  writeFileSync(join(root, 'pub', 'index.html'), '<p>ok</p>');
  writeFileSync(join(root, 'pub', 'a.js'), 'export {}');
  writeFileSync(join(root, 'pub', 'b.mjs'), 'export {}');
  writeFileSync(join(root, 'pub', 'dati.bin'), 'x');
  writeFileSync(join(root, 'pub', '.nascosto.js'), 'x');
  writeFileSync(join(root, 'segreto.json'), '{"password":"x"}');
  symlinkSync('../segreto.json', join(root, 'pub', 'link.json'));
  return { root, mounts: { '/pub/': join(root, 'pub') } };
}

test('serve i file con il tipo giusto e index.html per la cartella', async () => {
  const { root, mounts } = setup();
  try {
    const js = await serveStatic(mounts, '/pub/a.js');
    assert.equal(js.type, 'text/javascript; charset=utf-8');
    assert.equal(js.body.toString(), 'export {}');
    const mjs = await serveStatic(mounts, '/pub/b.mjs');
    assert.equal(mjs.type, 'text/javascript; charset=utf-8');
    assert.equal((await serveStatic(mounts, '/pub/')).type, 'text/html; charset=utf-8');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('niente file fuori cartella, nascosti, di tipo ignoto o inesistenti', async () => {
  const { root, mounts } = setup();
  try {
    for (const path of [
      '/pub/../segreto.json', '/pub/%2e%2e/segreto.json', '/pub/..%2fsegreto.json',
      '/pub/.nascosto.js', '/pub/dati.bin', '/pub/manca.js', '/pub/%E0%A4%A', '/altro/a.js', '/pub/a.js%00.html', '/pub/link.json',
    ]) {
      assert.equal(await serveStatic(mounts, path), null, path);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
