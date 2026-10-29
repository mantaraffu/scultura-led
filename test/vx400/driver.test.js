import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVx400 } from '../../server/vx400/driver.js';
import { createFakeVx400 } from '../../server/vx400/fake.js';

const quiet = { info() {}, warn() {} };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(fn, ms = 2000) {
  const end = Date.now() + ms;
  while (!fn()) {
    if (Date.now() > end) throw new Error('tempo scaduto');
    await wait(10);
  }
}

async function setup(options = {}) {
  const fake = createFakeVx400();
  const port = await fake.listen();
  const changes = [];
  const vx = createVx400({
    host: '127.0.0.1', port, timeoutMs: 150, pingMs: 100, retryMs: 30, maxRetryMs: 120,
    log: quiet, onChange: (c) => changes.push(c), ...options,
  });
  return { fake, port, vx, changes, async done() { vx.stop(); await fake.close(); } };
}

test('alla connessione riapplica tutto lo stato voluto e legge il modello', async () => {
  const { fake, vx, changes, done } = await setup();
  try {
    vx.start();
    await until(() => vx.status().connected);
    assert.deepEqual(fake.state, { brightness: 255, mode: 'normal', testPattern: null, preset: null });
    const s = vx.status();
    assert.equal(s.model, '1162');
    assert.equal(s.enabled, true);
    assert.equal(typeof s.lastAck, 'string');
    assert.deepEqual(s.desired, { brightness: 1, mode: 'normal' });
    assert.deepEqual(changes, [true]);
  } finally {
    await done();
  }
});

test('comandi con il controller connesso', async () => {
  const { fake, vx, done } = await setup();
  try {
    vx.start();
    await until(() => vx.status().connected);
    assert.equal(await vx.setBrightness(0.5), true);
    assert.equal(await vx.setMode('blackout'), true);
    assert.equal(await vx.testPattern(3), true);
    assert.equal(await vx.loadPreset(2), true);
    assert.deepEqual(fake.state, { brightness: 128, mode: 'blackout', testPattern: 3, preset: 2 });
    assert.equal((await vx.readInputStatus()).length, 512);
    await assert.rejects(vx.setMode('spento'), RangeError);
    await assert.rejects(vx.setBrightness(Number.NaN), RangeError);
  } finally {
    await done();
  }
});

test('ping periodico', async () => {
  const { fake, vx, done } = await setup();
  try {
    vx.start();
    await until(() => vx.status().connected);
    const before = fake.requests.length;
    await wait(350);
    assert.ok(fake.requests.length - before >= 2, 'almeno 2 ping in 350 ms con pingMs 100');
  } finally {
    await done();
  }
});

test('dopo un\'interruzione si riconnette e riapplica lo stato cambiato nel frattempo', async () => {
  const { fake, vx, changes, done } = await setup();
  try {
    vx.start();
    await until(() => vx.status().connected);
    fake.set({ silent: true });
    await until(() => !vx.status().connected);
    assert.equal(await vx.setBrightness(0.2), false);
    assert.equal(await vx.setMode('blackout'), false);
    fake.state.brightness = null;
    fake.state.mode = null;
    fake.set({ silent: false });
    await until(() => vx.status().connected);
    assert.deepEqual([fake.state.brightness, fake.state.mode], [51, 'blackout']);
    assert.deepEqual(changes, [true, false, true]);
    assert.equal(vx.status().lastError, null);
  } finally {
    await done();
  }
});

test('connessione chiusa dal controller → riconnessione', async () => {
  const { fake, vx, done } = await setup();
  try {
    vx.start();
    await until(() => vx.status().connected);
    fake.dropConnections();
    await until(() => !vx.status().connected);
    await until(() => vx.status().connected);
    assert.equal(fake.connections(), 1);
  } finally {
    await done();
  }
});

test('attesa crescente tra i tentativi, fino al massimo', async () => {
  const attempts = [];
  const vx = createVx400({
    host: 'x', retryMs: 20, maxRetryMs: 80, log: quiet,
    connect: async () => { attempts.push(Date.now()); throw new Error('rifiutata'); },
  });
  vx.start();
  await until(() => attempts.length >= 6, 3000);
  vx.stop();
  const gaps = attempts.slice(1).map((t, i) => t - attempts[i]);
  for (const [i, expected] of [20, 40, 80, 80, 80].entries()) {
    assert.ok(gaps[i] >= expected - 5, `attesa ${i}: ${gaps[i]} ms, attesi almeno ${expected}`);
    assert.ok(gaps[i] < expected + 150, `attesa ${i}: ${gaps[i]} ms, attesi circa ${expected}`);
  }
  assert.match(vx.status().lastError, /rifiutata/);
  assert.ok(vx.status().failures >= 6);
});

test('ack di errore alla connessione → non connesso, errore nello stato, nuovi tentativi', async () => {
  const { fake, vx, done } = await setup();
  try {
    fake.set({ ack: 1 });
    vx.start();
    await until(() => vx.status().failures >= 2);
    assert.equal(vx.status().connected, false);
    assert.match(vx.status().lastError, /ack 0x01/);
    fake.set({ ack: 0 });
    await until(() => vx.status().connected);
  } finally {
    await done();
  }
});

test('ack di errore su un comando → non connesso; torna l\'ack buono → si riconnette e riapplica', async () => {
  const { fake, vx, done } = await setup();
  try {
    vx.start();
    await until(() => vx.status().connected);
    fake.set({ ack: 2 });
    assert.equal(await vx.setMode('blackout'), false);
    assert.equal(vx.status().connected, false);
    assert.match(vx.status().lastError, /ack 0x02/);
    fake.set({ ack: 0 });
    await until(() => vx.status().connected);
    assert.equal(fake.state.mode, 'blackout');
  } finally {
    await done();
  }
});

test('stop chiude la connessione e non riprova', async () => {
  const { fake, vx, changes, done } = await setup();
  try {
    vx.start();
    await until(() => vx.status().connected);
    vx.stop();
    await wait(200);
    assert.equal(fake.connections(), 0);
    assert.equal(vx.status().connected, false);
    assert.deepEqual(changes, [true, false]);
  } finally {
    await done();
  }
});

test('stato cambiato durante l\'handshake viene applicato comunque', async () => {
  const { fake, vx, done } = await setup();
  try {
    fake.set({ delayMs: 40 });
    vx.start();
    await wait(60);
    await vx.setBrightness(0.2);
    await vx.setMode('blackout');
    await until(() => vx.status().connected);
    assert.equal(fake.state.brightness, 51);
    assert.equal(fake.state.mode, 'blackout');
  } finally {
    await done();
  }
});

test('un onChange che lancia non ferma la riconnessione', async () => {
  const { fake, vx, done } = await setup({ onChange: () => { throw new Error('boom'); } });
  try {
    vx.start();
    await until(() => vx.status().connected);
    fake.dropConnections();
    await until(() => !vx.status().connected);
    await until(() => vx.status().connected);
    assert.equal(fake.connections(), 1);
  } finally {
    await done();
  }
});

test('ogni reapplyEvery ping riscrive luminosità e modalità (modifiche dal pannello frontale)', async () => {
  const { fake, vx, done } = await setup({ pingMs: 40, reapplyEvery: 2 });
  try {
    vx.start();
    await until(() => vx.status().connected);
    await vx.setBrightness(0.5);
    // Qualcuno cambia luminosità e modalità dal pannello frontale.
    fake.state.brightness = 10;
    fake.state.mode = 'freeze';
    await until(() => fake.state.brightness === 128 && fake.state.mode === 'normal');
  } finally {
    await done();
  }
});

test('failures: un fallimento per tentativo, messaggi con un solo "VX400:"', async () => {
  let attempts = 0;
  const warnings = [];
  const { vx, done } = await setup({
    retryMs: 10,
    maxRetryMs: 10,
    log: { info() {}, warn: (m) => warnings.push(m) },
    connect: async () => {
      attempts++;
      throw new Error('VX400 127.0.0.1:5200: connect ECONNREFUSED');
    },
  });
  try {
    vx.start();
    await until(() => attempts >= 4);
    vx.stop();
    await wait(30);
    assert.equal(vx.status().failures, attempts);
    assert.ok(warnings.length > 0);
    for (const w of warnings) assert.doesNotMatch(w, /VX400:? VX400/);
  } finally {
    await done();
  }
});

test('un timeout dà un solo fallimento e un solo avviso', async () => {
  const warnings = [];
  const { fake, vx, done } = await setup({ retryMs: 5000, log: { info() {}, warn: (m) => warnings.push(m) } });
  try {
    vx.start();
    await until(() => vx.status().connected);
    fake.set({ silent: true });
    await vx.setBrightness(0.3);
    await until(() => !vx.status().connected);
    await wait(50);
    assert.equal(vx.status().failures, 1);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /^VX400: nessuna risposta/);
  } finally {
    await done();
  }
});

test('MCTRL660: riapplica solo la luminosità, blackout con luminosità 0, il resto non c\'è', async () => {
  const { fake, vx, done } = await setup({ model: 'mctrl660' });
  try {
    vx.start();
    await until(() => vx.status().connected);
    assert.deepEqual(fake.state, { brightness: 255, mode: null, testPattern: null, preset: null });
    assert.equal(vx.status().controller, 'MCTRL660');

    assert.equal(await vx.setBrightness(0.5), true);
    assert.equal(await vx.setMode('blackout'), true);
    assert.equal(fake.state.brightness, 0);
    // Spenta: la luminosità cambia nello stato voluto ma il controller resta a 0.
    assert.equal(await vx.setBrightness(0.8), true);
    assert.equal(fake.state.brightness, 0);
    assert.equal(await vx.setMode('normal'), true);
    assert.equal(fake.state.brightness, 204);
    assert.equal(fake.state.mode, null);

    await assert.rejects(vx.setMode('freeze'), /MCTRL660: freeze/);
    await assert.rejects(vx.testPattern(3), /non disponibile/);
    await assert.rejects(vx.loadPreset(1), /non disponibile/);
    await assert.rejects(vx.readInputStatus(), /non disponibile/);
    assert.equal(vx.status().desired.mode, 'normal');
  } finally {
    await done();
  }
});

test('MCTRL660 spento alla riconnessione: riparte a luminosità 0', async () => {
  const { fake, vx, done } = await setup({ model: 'mctrl660' });
  try {
    vx.start();
    await until(() => vx.status().connected);
    await vx.setMode('blackout');
    fake.dropConnections();
    fake.state.brightness = 255;
    await until(() => !vx.status().connected);
    await until(() => vx.status().connected);
    assert.equal(fake.state.brightness, 0);
  } finally {
    await done();
  }
});

test('modello sconosciuto: errore subito', () => {
  assert.throws(() => createVx400({ model: 'vx1000', host: 'x', log: quiet }), RangeError);
});
