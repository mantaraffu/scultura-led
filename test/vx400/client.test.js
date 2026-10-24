import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectVx400 } from '../../server/vx400/client.js';
import { createFakeVx400 } from '../../server/vx400/fake.js';
import { commands } from '../../server/vx400/protocol.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function setup(options = {}) {
  const fake = createFakeVx400();
  const port = await fake.listen();
  const conn = await connectVx400({ host: '127.0.0.1', port, ...options });
  return { fake, port, conn, async done() { conn.close(); await fake.close(); } };
}

test('risposte ai comandi e richieste in fila, una alla volta', async () => {
  const { fake, conn, done } = await setup();
  try {
    fake.set({ delayMs: 60 });
    const [model, ok] = await Promise.all([conn.request(commands.ping()), conn.request(commands.brightness(128))]);
    assert.deepEqual([...model], [0x11, 0x62]);
    assert.equal(ok.length, 0);
    assert.equal(fake.state.brightness, 128);
    assert.deepEqual(fake.requests.map((r) => r.serial), [1, 2]);
    assert.ok(fake.requests[1].at - fake.requests[0].at >= 50, 'la seconda parte dopo la prima risposta');
  } finally {
    await done();
  }
});

test('ack diverso da 0 → errore, la connessione resta aperta', async () => {
  const { fake, conn, done } = await setup();
  try {
    fake.set({ ack: 2 });
    await assert.rejects(conn.request(commands.brightness(1)), /ack 0x02/);
    fake.set({ ack: 0 });
    assert.deepEqual([...(await conn.request(commands.ping()))], [0x11, 0x62]);
  } finally {
    await done();
  }
});

test('nessuna risposta → errore dopo il timeout e connessione chiusa', async () => {
  const { fake, conn, done } = await setup({ timeoutMs: 100 });
  try {
    fake.set({ silent: true });
    let closed = false;
    let cause = null;
    conn.onClose((err) => { closed = true; cause = err; });
    const started = Date.now();
    await assert.rejects(conn.request(commands.ping()), /nessuna risposta entro 100 ms/);
    assert.ok(Date.now() - started >= 90);
    await wait(20);
    assert.equal(closed, true);
    assert.match(cause.message, /nessuna risposta/);
    assert.equal(conn.closed, true);
    await assert.rejects(conn.request(commands.ping()), /nessuna risposta|connessione chiusa/);
  } finally {
    await done();
  }
});

test('connessione chiusa dal controller durante una richiesta', async () => {
  const { fake, conn, done } = await setup();
  try {
    fake.set({ silent: true });
    const pending = conn.request(commands.ping());
    await wait(20);
    fake.dropConnections();
    await assert.rejects(pending, /connessione chiusa/);
  } finally {
    await done();
  }
});

test('controller irraggiungibile → errore con indirizzo e porta', async () => {
  const fake = createFakeVx400();
  const port = await fake.listen();
  await fake.close();
  await assert.rejects(connectVx400({ host: '127.0.0.1', port }), new RegExp(`VX400 127\\.0\\.0\\.1:${port}`));
});

test('onClose registrato dopo la chiusura viene chiamato subito', async () => {
  const { conn, done } = await setup();
  conn.close();
  await wait(20);
  let called = false;
  conn.onClose(() => { called = true; });
  assert.equal(called, true);
  await done();
});
