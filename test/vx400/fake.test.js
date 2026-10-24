import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connect } from 'node:net';
import { createFakeVx400 } from '../../server/vx400/fake.js';
import { commands, encode, createParser } from '../../server/vx400/protocol.js';

// Manda frame grezzi e raccoglie le risposte: torna appena ne sono arrivate `expect` (per default una per
// frame inviato), oppure allo scadere di `ms` come tetto. Per le verifiche negative usare
// `{ expect: Infinity, ms }`, che aspetta la finestra e restituisce quello che è arrivato.
async function exchange(port, frames, { expect = frames.length, ms = 2000 } = {}) {
  const socket = connect(port, '127.0.0.1');
  await new Promise((resolve) => socket.once('connect', resolve));
  const push = createParser();
  const replies = [];
  let enough;
  const arrived = new Promise((resolve) => { enough = resolve; });
  socket.on('data', (chunk) => {
    replies.push(...push(chunk));
    if (replies.length >= expect) enough();
  });
  socket.write(Buffer.concat(frames));
  await Promise.race([arrived, new Promise((resolve) => setTimeout(resolve, ms))]);
  socket.destroy();
  return replies;
}

test('risponde al ping con il modello e ricorda luminosità, modalità, pattern e preset', async () => {
  const fake = createFakeVx400();
  const port = await fake.listen();
  try {
    const replies = await exchange(port, [
      encode(commands.ping(), 1),
      encode(commands.brightness(128), 2),
      encode(commands.display('blackout'), 3),
      encode(commands.preset(4), 4),
    ]);
    assert.deepEqual(replies.map((r) => [r.serial, r.ack, [...r.data]]), [
      [1, 0, [0x11, 0x62]], [2, 0, []], [3, 0, []], [4, 0, []],
    ]);
    assert.deepEqual(fake.state, { brightness: 128, mode: 'blackout', testPattern: null, preset: 4 });
    await exchange(port, [encode(commands.testPattern(2), 5)]);
    assert.equal(fake.state.testPattern, 2);
    await exchange(port, [encode(commands.display('normal'), 6)]);
    assert.deepEqual([fake.state.mode, fake.state.testPattern], ['normal', null]);
    assert.equal(fake.requests.length, 6);
    assert.equal(typeof fake.requests[0].at, 'number');
  } finally {
    await fake.close();
  }
});

test('letture sconosciute: zeri della lunghezza chiesta', async () => {
  const fake = createFakeVx400();
  const port = await fake.listen();
  try {
    const [r] = await exchange(port, [encode(commands.inputStatus(), 1)]);
    assert.equal(r.data.length, 256);
    assert.ok(r.data.every((b) => b === 0));
  } finally {
    await fake.close();
  }
});

test('guasti simulati: silenzio, ack di errore, ritardo, connessioni chiuse', async () => {
  const fake = createFakeVx400();
  const port = await fake.listen();
  try {
    fake.set({ silent: true });
    assert.deepEqual(await exchange(port, [encode(commands.brightness(10), 1)], { expect: Infinity, ms: 100 }), []);
    assert.equal(fake.state.brightness, null);

    fake.set({ silent: false, ack: 2 });
    const [err] = await exchange(port, [encode(commands.brightness(10), 2)]);
    assert.equal(err.ack, 2);
    assert.equal(fake.state.brightness, null);

    fake.set({ ack: 0, delayMs: 300 });
    assert.deepEqual(await exchange(port, [encode(commands.ping(), 3)], { expect: Infinity, ms: 50 }), []);
    // La risposta ritardata del serial 3 arriva su un socket già chiuso e viene scartata.
    const [late] = await exchange(port, [encode(commands.ping(), 4)]);
    assert.equal(late.serial, 4);

    fake.set({ delayMs: 0 });
    // Le connessioni dei passi precedenti possono essere ancora in chiusura lato server: aspettiamo che spariscano.
    for (let i = 0; i < 100 && fake.connections() !== 0; i++) await new Promise((r) => setTimeout(r, 10));
    const socket = connect(port, '127.0.0.1');
    await new Promise((resolve) => socket.once('connect', resolve));
    const closed = new Promise((resolve) => socket.once('close', resolve));
    for (let i = 0; i < 100 && fake.connections() !== 1; i++) await new Promise((r) => setTimeout(r, 10));
    assert.equal(fake.connections(), 1);
    fake.dropConnections();
    await closed;
  } finally {
    await fake.close();
  }
});

test('un codice di modalità sconosciuto non cambia lo stato', async () => {
  const fake = createFakeVx400();
  const port = await fake.listen();
  try {
    await exchange(port, [encode(commands.display('blackout'), 1)]);
    await exchange(port, [encode([...commands.display('normal').slice(0, 16), 0x09, 0x00], 2)]);
    assert.deepEqual(fake.state, { brightness: null, mode: 'blackout', testPattern: null, preset: null });
  } finally {
    await fake.close();
  }
});

test('close() risolve anche senza listen()', async () => {
  await createFakeVx400().close();
});
