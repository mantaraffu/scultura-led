import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createConnection } from 'node:net';
import { connectVx400, connectSerial } from '../../server/vx400/client.js';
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

// Porta seriale finta: apre una connessione TCP al finto controller e ne inoltra i byte.
function fakeSerialPort(port, { fail = null, openDelayMs = 0 } = {}) {
  const made = [];
  class Port extends EventEmitter {
    constructor(opts) {
      super();
      this.opts = opts;
      made.push(this);
    }
    open(cb) {
      if (fail) return setTimeout(() => cb(new Error(fail)), openDelayMs);
      this.socket = createConnection({ host: '127.0.0.1', port });
      this.socket.on('data', (d) => this.emit('data', d));
      this.socket.on('close', () => this.emit('close'));
      this.socket.on('error', () => {});
      this.socket.once('connect', () => setTimeout(() => cb(null), openDelayMs));
    }
    get isOpen() { return Boolean(this.socket) && !this.closed; }
    write(b) { this.socket.write(b); }
    close(cb) { this.closed = true; this.socket.destroy(); cb?.(null); }
    destroy() { this.destroyed = true; this.socket?.destroy(); }
  }
  return { Port, made };
}

test('connectSerial: apre la porta a 1 Mbit/s e parla lo stesso protocollo', async () => {
  const fake = createFakeVx400();
  const port = await fake.listen();
  const { Port, made } = fakeSerialPort(port);
  const conn = await connectSerial({ path: '/dev/cu.test', SerialPort: Port });
  try {
    assert.deepEqual(made[0].opts, { path: '/dev/cu.test', baudRate: 1048576, autoOpen: false });
    assert.equal((await conn.request(commands.ping())).toString('hex'), '1162');
    await conn.request(commands.brightness(10));
    assert.equal(fake.state.brightness, 10);
    const closed = new Promise((r) => conn.onClose(r));
    conn.close();
    await closed;
    assert.equal(made[0].closed, true, 'la porta va chiusa con close(), destroy() la lascerebbe aperta');
  } finally {
    conn.close();
    await fake.close();
  }
});

test('connectSerial: porta che non si apre → errore con il percorso', async () => {
  const { Port } = fakeSerialPort(0, { fail: 'Resource busy' });
  await assert.rejects(connectSerial({ path: '/dev/cu.test', SerialPort: Port }), /VX400 \/dev\/cu\.test: Resource busy/);
});

test('connectSerial: apertura troppo lenta → errore, e la porta aperta dopo viene chiusa', async () => {
  const fake = createFakeVx400();
  const port = await fake.listen();
  const { Port, made } = fakeSerialPort(port, { openDelayMs: 100 });
  try {
    await assert.rejects(connectSerial({ path: '/dev/cu.test', SerialPort: Port, connectTimeoutMs: 20 }), /apertura scaduta/);
    await wait(150);
    assert.equal(made[0].closed, true);
  } finally {
    await fake.close();
  }
});
