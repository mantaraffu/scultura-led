import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectLive, liveUrl } from '../../panel/live.js';

function setup() {
  const sockets = [];
  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      sockets.push(this);
    }

    close() {
      this.closed = true;
    }
  }
  const timers = [];
  const states = [];
  const statuses = [];
  const live = connectLive({
    url: 'ws://h/ws?role=panel',
    onState: (s) => states.push(s),
    onStatus: (s) => statuses.push(s),
    WebSocketImpl: FakeWebSocket,
    setTimer: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; },
    clearTimer: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
  });
  return { live, sockets, timers, states, statuses };
}

test('stato dai messaggi "state"; altri messaggi e testo rotto ignorati', () => {
  const s = setup();
  s.sockets[0].onopen();
  s.sockets[0].onmessage({ data: JSON.stringify({ type: 'state', state: { a: 1 } }) });
  s.sockets[0].onmessage({ data: JSON.stringify({ type: 'snapshot' }) });
  s.sockets[0].onmessage({ data: '{rotto' });
  assert.deepEqual(s.states, [{ a: 1 }]);
  assert.deepEqual(s.statuses, ['online']);
});

test('chiusura: riconnessione con attesa crescente fino a 15 s, poi di nuovo 1 s dopo una connessione riuscita', () => {
  const s = setup();
  const waits = [];
  for (let i = 0; i < 6; i++) {
    s.sockets.at(-1).onclose({ code: 1006 });
    waits.push(s.timers[0].ms);
    s.timers.shift().fn();
  }
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 15000, 15000]);
  assert.equal(s.statuses.at(-1), 'offline');
  s.sockets.at(-1).onopen();
  s.sockets.at(-1).onclose({ code: 1006 });
  assert.equal(s.timers[0].ms, 1000);
});

test('1008: accesso negato, niente riconnessione; close ferma tutto', () => {
  const s = setup();
  s.sockets[0].onclose({ code: 1008 });
  assert.deepEqual(s.statuses, ['denied']);
  assert.equal(s.timers.length, 0);
  const t = setup();
  t.live.close();
  assert.equal(t.sockets[0].closed, true);
  t.sockets[0].onclose({ code: 1000 });
  assert.equal(t.timers.length, 0);
});

test('liveUrl: ws in http, wss in https', () => {
  assert.equal(liveUrl({ protocol: 'http:', host: '10.0.0.5:8080' }), 'ws://10.0.0.5:8080/ws?role=panel');
  assert.equal(liveUrl({ protocol: 'https:', host: 'scultura.example.it' }), 'wss://scultura.example.it/ws?role=panel');
});
