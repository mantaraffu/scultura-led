import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, unlinkSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { watchScenes } from '../server/scenes-watch.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('tempo scaduto');
    await wait(20);
  }
}

test('scene aggiunte, cambiate e tolte: una chiamata per raffica; bozze e altri file ignorati', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scenes-'));
  let calls = 0;
  const w = watchScenes({ dir, onChange: () => calls++, debounceMs: 100 });
  try {
    await wait(100); // fs.watch su macOS parte con un attimo di ritardo
    writeFileSync(join(dir, 'a.js'), '1');
    writeFileSync(join(dir, 'a.js'), '2');
    writeFileSync(join(dir, 'b.js'), '1');
    await until(() => calls === 1);
    await wait(250);
    assert.equal(calls, 1);

    writeFileSync(join(dir, '_bozza.js'), '1');
    writeFileSync(join(dir, '.nascosta.js'), '1');
    writeFileSync(join(dir, 'note.txt'), '1');
    await wait(300);
    assert.equal(calls, 1);

    unlinkSync(join(dir, 'a.js'));
    await until(() => calls === 2);
  } finally {
    w.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dopo close nessuna chiamata; cartella mancante: avviso, nessun errore', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'scenes-'));
  let calls = 0;
  const w = watchScenes({ dir, onChange: () => calls++, debounceMs: 50 });
  w.close();
  writeFileSync(join(dir, 'a.js'), '1');
  await wait(200);
  assert.equal(calls, 0);
  rmSync(dir, { recursive: true, force: true });

  const warnings = [];
  const missing = watchScenes({ dir: join(dir, 'non-esiste'), onChange() {}, log: { warn: (m) => warnings.push(m) } });
  assert.doesNotThrow(() => missing.close());
  assert.match(warnings.join(), /non sorvegliata/);
});
