import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRunner } from '../../server/sources/runner.js';

// Timer finto: registra i ritardi richiesti senza aspettare.
function fakeTimers() {
  const delays = [];
  let pending = null;
  return {
    delays,
    setTimer: (fn, ms) => { delays.push(ms); pending = fn; return 1; },
    clearTimer: () => { pending = null; },
    fire: () => pending(),
  };
}

test('successo: letture passate e intervallo normale', async () => {
  const t = fakeTimers();
  const got = [];
  const runner = createRunner({
    source: { name: 's', poll: async () => [{ v: 1 }] },
    intervalMs: 1000, onReadings: (r) => got.push(...r), setTimer: t.setTimer, clearTimer: t.clearTimer,
  });
  await runner.start();
  assert.deepEqual(got, [{ v: 1 }]);
  assert.deepEqual(t.delays, [1000]);
  assert.equal(runner.status().ok, true);
});

test('errori consecutivi: attesa che raddoppia fino al tetto, poi torna normale', async () => {
  const t = fakeTimers();
  let fail = true;
  const runner = createRunner({
    source: { name: 's', poll: async () => { if (fail) throw new Error('giù'); return []; } },
    intervalMs: 1000, maxBackoffMs: 5000, onReadings: () => {}, setTimer: t.setTimer, clearTimer: t.clearTimer,
  });
  await runner.start();
  await t.fire();
  await t.fire();
  assert.deepEqual(t.delays, [2000, 4000, 5000]);
  assert.equal(runner.status().failures, 3);
  assert.equal(runner.status().lastError, 'giù');
  fail = false;
  await t.fire();
  assert.equal(t.delays.at(-1), 1000);
  assert.equal(runner.status().failures, 0);
});

test('stop ferma i giri successivi', async () => {
  const t = fakeTimers();
  const runner = createRunner({
    source: { name: 's', poll: async () => [] }, intervalMs: 1000, onReadings: () => {},
    setTimer: t.setTimer, clearTimer: t.clearTimer,
  });
  await runner.start();
  runner.stop();
  assert.equal(t.delays.length, 1);
});

test('consumatore che lancia: la fonte resta ok, intervallo normale, errore registrato', async () => {
  const t = fakeTimers();
  const logged = [];
  const runner = createRunner({
    source: { name: 's', poll: async () => [{ v: 1 }] }, intervalMs: 1000,
    onReadings: () => { throw new Error('store rotto'); },
    log: { warn: (m) => logged.push(m) }, setTimer: t.setTimer, clearTimer: t.clearTimer,
  });
  await runner.start();
  assert.equal(runner.status().ok, true);
  assert.equal(runner.status().failures, 0);
  assert.deepEqual(t.delays, [1000]);
  assert.match(logged.join(), /store rotto/);
});

test('onReadings asincrono che rifiuta: nessuna eccezione non gestita', async () => {
  const t = fakeTimers();
  const runner = createRunner({
    source: { name: 's', poll: async () => [] }, intervalMs: 1000,
    onReadings: async () => { throw new Error('no'); }, setTimer: t.setTimer, clearTimer: t.clearTimer,
  });
  await runner.start();
  assert.equal(runner.status().ok, true);
  assert.deepEqual(t.delays, [1000]);
});

test('onStatus che lancia: il ciclo continua', async () => {
  const t = fakeTimers();
  const runner = createRunner({
    source: { name: 's', poll: async () => [] }, intervalMs: 1000, onReadings: () => {},
    onStatus: () => { throw new Error('boom'); }, setTimer: t.setTimer, clearTimer: t.clearTimer,
  });
  await runner.start();
  assert.deepEqual(t.delays, [1000]);
});

test('valori lanciati non-Error: lastError è una stringa', async () => {
  const t = fakeTimers();
  const runner = createRunner({
    source: { name: 's', poll: async () => { throw 'testo'; } }, intervalMs: 1000, onReadings: () => {},
    setTimer: t.setTimer, clearTimer: t.clearTimer,
  });
  await runner.start();
  assert.equal(runner.status().lastError, 'testo');
  assert.equal(runner.status().ok, false);
});

test('start idempotente: un secondo start non crea un secondo ciclo', async () => {
  const t = fakeTimers();
  let polls = 0;
  const runner = createRunner({
    source: { name: 's', poll: async () => { polls++; return []; } }, intervalMs: 1000, onReadings: () => {},
    setTimer: t.setTimer, clearTimer: t.clearTimer,
  });
  await runner.start();
  await runner.start();
  assert.equal(polls, 1);
  assert.equal(t.delays.length, 1);
  runner.stop();
  await runner.start(); // dopo lo stop si può ripartire
  assert.equal(polls, 2);
});
