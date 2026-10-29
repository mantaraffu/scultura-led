import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFakeVx400 } from '../../server/vx400/fake.js';
import { checkVx400 } from '../../server/tools/vx400-check.js';

test('vx400:check legge modello e ingresso senza scrivere niente', async () => {
  const fake = createFakeVx400();
  const port = await fake.listen();
  try {
    const result = await checkVx400({ host: '127.0.0.1', port });
    assert.equal(result.model, '1162');
    assert.equal(result.modelName, 'VX400');
    assert.equal(result.inputStatus.length, 512);
    assert.equal(result.inputError, null);
    assert.equal(fake.requests.length, 2);
    assert.ok(fake.requests.every((r) => r.code === 0), 'solo letture');
    assert.deepEqual(fake.state, { brightness: null, mode: null, testPattern: null, preset: null });
  } finally {
    await fake.close();
  }
});

test('vx400:check: un errore sull\'ingresso non nasconde il modello', async () => {
  const fake = createFakeVx400();
  const port = await fake.listen();
  try {
    let n = 0;
    const result = await checkVx400({
      host: '127.0.0.1', port,
      connect: async (opts) => {
        const { connectVx400 } = await import('../../server/vx400/client.js');
        const conn = await connectVx400(opts);
        return { ...conn, request: (body) => (n++ === 0 ? conn.request(body) : Promise.reject(new Error('VX400: ack 0x01'))), close: () => conn.close() };
      },
    });
    assert.equal(result.model, '1162');
    assert.equal(result.inputStatus, null);
    assert.match(result.inputError, /ack 0x01/);
  } finally {
    await fake.close();
  }
});

test('vx400:check su un MCTRL660 legge solo il modello', async () => {
  const conn = { requests: [], async request(body) { this.requests.push(body); return Buffer.from([0x01, 0x11]); }, close() {} };
  const result = await checkVx400({ path: '/dev/cu.test', connect: async (opts) => (assert.equal(opts.path, '/dev/cu.test'), conn) });
  assert.equal(result.modelName, 'MCTRL660');
  assert.equal(conn.requests.length, 1);
});
