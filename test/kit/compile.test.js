import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileScene, parseScene, lineFromStack } from '../../kit/compile.js';

test.before(() => { globalThis.__kitGuard = () => false; });
test.after(() => { delete globalThis.__kitGuard; });

test('compile: carica un modulo scena e ne legge il default', async () => {
  const mod = await compileScene('export default { draw() { return 7; } };');
  assert.equal(typeof mod.default, 'object');
  assert.equal(mod.default.draw(), 7);
});

test('compile: la guardia entra nei cicli e ne esce quando scatta', async () => {
  const mod = await compileScene(`
    export default {
      draw() {
        let n = 0;
        for (let i = 0; i < 3; i++) n++;
        while (n < 5) n++;
        return n;
      },
    };
  `);
  assert.equal(mod.default.draw(), 5);

  globalThis.__kitGuard = () => true;
  try {
    const stop = await compileScene('export default { draw() { while (true) {} return 1; } };');
    assert.equal(stop.default.draw(), 1);
  } finally {
    globalThis.__kitGuard = () => false;
  }
});

test('compile: un errore di runtime riporta la riga scritta dallo studente', async () => {
  const mod = await compileScene('export default {\n  setup() {},\n  draw() { return nope; },\n};');
  try {
    mod.default.draw();
    assert.fail('doveva lanciare');
  } catch (err) {
    assert.match(err.message, /nope is not defined/);
    const at = lineFromStack(err.stack);
    assert.equal(at?.line, 3, err.stack);
  }
});

test('compile: rifiuta import, eval e Function', async () => {
  await assert.rejects(compileScene('import x from "./x.js"; export default {};'), /non possono importare/);
  await assert.rejects(compileScene('export default { draw() { eval("1"); } };'), /non possono usare eval/);
  await assert.rejects(compileScene('export default { draw() { new Function("return 1"); } };'), /non possono usare Function/);
});

test('compile: errore di sintassi con riga e colonna', async () => {
  const parsed = parseScene('export default {\n  draw() {\n    let x = ;\n  },\n};');
  assert.equal(parsed.ok, false);
  assert.equal(parsed.error.line, 3);
  await assert.rejects(compileScene('export default {\n  @\n};'), (err) => {
    assert.equal(err.phase, 'sintassi');
    assert.equal(err.line, 2);
    return true;
  });
});

test('compile: lineFromStack legge blob:, data: e Firefox', () => {
  assert.deepEqual(lineFromStack('Error\n  at blob:http://localhost/abc:12:7'), { line: 12, column: 7 });
  assert.deepEqual(lineFromStack('Error: x\n  at data:text/javascript,abc:4:2'), { line: 4, column: 2 });
  assert.deepEqual(lineFromStack('draw@blob:http://localhost/abc:9:3'), { line: 9, column: 3 });
  assert.equal(lineFromStack('Error: niente'), null);
});
