import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPlaylist, resolvePlaylist } from '../../server/scheduler/playlist.js';

const MIN = 60 * 1000;

function fakeTimers() {
  const timers = [];
  return {
    setTimer: (fn, ms) => {
      const t = { fn, ms };
      timers.push(t);
      return t;
    },
    clearTimer: (t) => {
      const i = timers.indexOf(t);
      if (i >= 0) timers.splice(i, 1);
    },
    fire() {
      timers.shift().fn();
    },
    pending: () => timers.length,
    last: () => timers.at(-1),
  };
}

function setup(raw, scenes) {
  const sent = [];
  const timers = fakeTimers();
  const list = { scenes };
  const pl = createPlaylist({
    config: resolvePlaylist(raw),
    listScenes: () => list.scenes,
    send: (m) => sent.push(m),
    now: () => 0,
    ...timers,
  });
  return { pl, sent, timers, list, names: () => sent.map((m) => m.name) };
}

test('senza voci girano tutte le scene in ordine alfabetico, 5 minuti ciascuna', () => {
  const { pl, sent, timers, names } = setup({}, ['b.js', 'a.js']);
  pl.start();
  assert.deepEqual(sent[0], { type: 'command', command: 'scene', name: 'a.js', params: {} });
  assert.equal(timers.last().ms, 5 * MIN);
  timers.fire();
  timers.fire();
  assert.deepEqual(names(), ['a.js', 'b.js', 'a.js']);
  assert.equal(timers.pending(), 1);
});

test('voci con durata e parametri; le voci con file mancante si saltano', () => {
  const { pl, sent, timers, names } = setup(
    { items: [{ scene: 'a.js', minutes: 2, params: { speed: 2 } }, { scene: 'manca.js' }, { scene: 'b.js' }] },
    ['a.js', 'b.js'],
  );
  pl.start();
  assert.deepEqual(sent[0].params, { speed: 2 });
  assert.equal(timers.last().ms, 2 * MIN);
  timers.fire();
  assert.equal(timers.last().ms, 5 * MIN);
  timers.fire();
  assert.deepEqual(names(), ['a.js', 'b.js', 'a.js']);
});

test('una sola scena: non la ricarica a ogni giro', () => {
  const { pl, timers, names } = setup({}, ['a.js']);
  pl.start();
  timers.fire();
  timers.fire();
  assert.deepEqual(names(), ['a.js']);
  assert.equal(timers.pending(), 1);
});

test('refresh: una scena nuova non interrompe; la scena corrente cancellata passa subito alla successiva', () => {
  const { pl, list, names } = setup({}, ['a.js', 'b.js', 'c.js']);
  pl.start();
  list.scenes = ['a.js', 'b.js', 'c.js', 'd.js'];
  pl.refresh();
  assert.deepEqual(names(), ['a.js']);
  list.scenes = ['b.js', 'c.js', 'd.js'];
  pl.refresh();
  assert.deepEqual(names(), ['a.js', 'b.js']);
});

test('nessuna scena: nessun comando, si ricontrolla ogni minuto', () => {
  const { pl, list, timers, names } = setup({}, []);
  pl.start();
  assert.deepEqual(names(), []);
  assert.equal(timers.last().ms, MIN);
  list.scenes = ['a.js'];
  timers.fire();
  assert.deepEqual(names(), ['a.js']);
});

test('current e status', () => {
  const { pl } = setup({ items: [{ scene: 'a.js', minutes: 1, params: { k: 1 } }] }, ['a.js']);
  assert.equal(pl.current(), null);
  pl.start();
  assert.deepEqual(pl.current(), { name: 'a.js', params: { k: 1 } });
  assert.deepEqual(pl.status(), {
    scene: 'a.js', index: 0, startedAt: new Date(0).toISOString(), endsAt: new Date(MIN).toISOString(), available: 1,
  });
});

test('stop ferma il timer', () => {
  const { pl, timers } = setup({}, ['a.js', 'b.js']);
  pl.start();
  pl.stop();
  assert.equal(timers.pending(), 0);
});

test('file sbagliati: messaggi chiari', () => {
  const bad = (raw, re) => assert.throws(() => resolvePlaylist(raw), re);
  bad({ defaultMinutes: 0 }, /defaultMinutes/);
  bad({ items: {} }, /items/);
  bad({ items: [{ scene: 'a' }] }, /voce 1: scene/);
  bad({ items: [{ scene: 'a.js', minutes: -1 }] }, /voce 1: minutes/);
  bad({ items: [{ scene: 'a.js', params: [] }] }, /voce 1: params/);
  assert.deepEqual(resolvePlaylist({}), { defaultMinutes: 5, items: [] });
});

test('stop azzera la scena corrente: dopo un nuovo start il comando riparte', () => {
  const { pl, sent, timers } = setup({}, ['a.js']);
  pl.start();
  pl.stop();
  assert.equal(pl.current(), null);
  assert.equal(pl.status().scene, null);
  pl.start();
  assert.equal(sent.length, 2);
  assert.equal(timers.pending(), 1);
});

test('listScenes che lancia: nessuna eccezione, timer riarmato, poi riparte', () => {
  const sent = [];
  const warns = [];
  const timers = fakeTimers();
  let broken = true;
  const pl = createPlaylist({
    config: resolvePlaylist({}),
    listScenes: () => {
      if (broken) throw new Error('readdir');
      return ['a.js'];
    },
    send: (m) => sent.push(m),
    now: () => 0,
    log: { warn: (m) => warns.push(m) },
    ...timers,
  });
  pl.start();
  assert.equal(timers.pending(), 1);
  assert.equal(timers.last().ms, MIN);
  assert.equal(warns.length >= 1, true);
  broken = false;
  timers.fire();
  assert.deepEqual(sent.map((m) => m.name), ['a.js']);
  assert.equal(timers.pending(), 1);
});

test('send che lancia: nessuna eccezione, timer armato, poi riparte', () => {
  const sent = [];
  const warns = [];
  const timers = fakeTimers();
  let broken = true;
  const pl = createPlaylist({
    config: resolvePlaylist({}),
    listScenes: () => ['a.js', 'b.js'],
    send: (m) => {
      if (broken) throw new Error('giù');
      sent.push(m);
    },
    now: () => 0,
    log: { warn: (m) => warns.push(m) },
    ...timers,
  });
  pl.start();
  assert.equal(timers.pending(), 1);
  assert.equal(warns.length, 1);
  broken = false;
  timers.fire();
  assert.deepEqual(sent.map((m) => m.name), ['b.js']);
  assert.equal(timers.pending(), 1);
});
