import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServerSim } from '../../kit/sim.js';

const metrics = {
  temperature: { unit: 'C', min: -5, max: 40, label: 'Temperatura' },
  pm10: { unit: 'ug/m3', min: 0, max: 100, label: 'PM10' },
};
const fixed = Date.parse('2026-10-27T10:00:00Z');

class FakeSocket {
  static last = null;

  constructor(url) {
    this.url = url;
    this.listeners = {};
    this.closed = false;
    FakeSocket.last = this;
  }

  addEventListener(type, fn) {
    (this.listeners[type] ??= []).push(fn);
  }

  emit(type, data) {
    for (const fn of this.listeners[type] ?? []) fn({ data });
  }

  close() {
    this.closed = true;
  }
}

test('server sim: snapshot, letture in diretta, ritocchi e chiusura', async () => {
  let now = fixed;
  const clock = {
    now: () => now,
    get speed() { return 1; },
    get paused() { return false; },
    setSpeed() {},
    pause() {},
    resume() {},
    advanceVirtual() {},
  };
  const sim = await createServerSim({ metrics, clock, url: 'ws://test/ws', WebSocketClass: FakeSocket });
  assert.equal(FakeSocket.last.url, 'ws://test/ws');

  FakeSocket.last.emit('message', JSON.stringify({
    type: 'snapshot',
    metrics,
    staleAfterMinutes: {},
    readings: [
      { source: 'simulator', sensor: 'A', metric: 'temperature', value: 12, ts: new Date(fixed - 20 * 60000).toISOString() },
      { source: 'simulator', sensor: 'A', metric: 'pm10', value: 7, ts: new Date(fixed - 20 * 60000).toISOString() },
    ],
  }));
  assert.equal(sim.data.get('temperature').value, 12);
  assert.equal(sim.data.get('pm10').value, 7);

  now = fixed + 60000;
  FakeSocket.last.emit('message', JSON.stringify({
    type: 'reading',
    readings: [{ source: 'simulator', sensor: 'A', metric: 'temperature', value: 20, ts: new Date(now).toISOString() }],
  }));
  assert.equal(sim.data.get('temperature').value, 20);

  sim.setOverride('pm10', { missing: true });
  assert.equal(sim.data.get('pm10'), null);
  sim.clearOverride('pm10');
  assert.equal(sim.data.get('pm10').value, 7);

  FakeSocket.last.emit('message', 'non json');
  assert.equal(sim.data.get('temperature').value, 20);
  assert.equal(await sim.tick(), false);

  sim.close();
  assert.equal(FakeSocket.last.closed, true);
});

test('server sim: senza WebSocket il kit lo dice', async () => {
  await assert.rejects(() => createServerSim({ metrics, WebSocketClass: null }), /WebSocket non disponibile/);
});
