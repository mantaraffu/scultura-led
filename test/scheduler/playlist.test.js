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
    scene: 'a.js', params: { k: 1 }, index: 0, startedAt: new Date(0).toISOString(), endsAt: new Date(MIN).toISOString(),
    available: 1, shown: false, trial: null,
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
  assert.deepEqual(resolvePlaylist({ items: [{ scene: 'a.js' }] }).items[0], { scene: 'a.js', minutes: 5, params: {}, enabled: true });
  bad({ items: [{ scene: 'a.js', enabled: 'no' }] }, /voce 1: enabled/);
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

test('voci disattivate: si saltano', () => {
  const { pl, timers, names } = setup({ items: [{ scene: 'a.js' }, { scene: 'b.js', enabled: false }, { scene: 'c.js' }] }, ['a.js', 'b.js', 'c.js']);
  pl.start();
  timers.fire();
  timers.fire();
  assert.deepEqual(names(), ['a.js', 'c.js', 'a.js']);
});

test('next: passa subito alla voce successiva', () => {
  const { pl, timers, names } = setup({}, ['a.js', 'b.js']);
  pl.start();
  pl.next();
  assert.deepEqual(names(), ['a.js', 'b.js']);
  assert.equal(timers.pending(), 1);
});

test('show: una scena per la durata della sua voce, poi la voce dopo quella in corso', () => {
  const { pl, sent, timers, names } = setup(
    { items: [{ scene: 'a.js', minutes: 1 }, { scene: 'b.js', minutes: 2 }, { scene: 'c.js', minutes: 3, params: { k: 3 } }] },
    ['a.js', 'b.js', 'c.js'],
  );
  pl.start();
  pl.show('c.js');
  assert.deepEqual(sent.at(-1), { type: 'command', command: 'scene', name: 'c.js', params: { k: 3 } });
  assert.equal(timers.last().ms, 3 * MIN);
  assert.equal(pl.status().shown, true);
  timers.fire();
  assert.deepEqual(names(), ['a.js', 'c.js', 'b.js']);
  assert.throws(() => pl.show('x.js'), /scena non trovata: x.js/);
});

test('prova: playlist in pausa, parametri dal vivo, scade dopo 5 minuti e ripete la voce in corso', () => {
  const { pl, sent, timers } = setup({ items: [{ scene: 'a.js', minutes: 2, params: { k: 1 } }, { scene: 'b.js' }] }, ['a.js', 'b.js']);
  pl.start();
  pl.trial('b.js', { k: 2 });
  assert.deepEqual(sent.at(-1), { type: 'command', command: 'scene', name: 'b.js', params: { k: 2 } });
  assert.equal(timers.pending(), 1);
  assert.equal(timers.last().ms, 5 * MIN);
  pl.trial('b.js', { k: 3 });
  assert.deepEqual(sent.at(-1), { type: 'command', command: 'params', params: { k: 3 } });
  assert.equal(timers.pending(), 1);
  assert.deepEqual(pl.current(), { name: 'b.js', params: { k: 3 } });
  assert.deepEqual(pl.status().trial, { scene: 'b.js', params: { k: 3 }, endsAt: new Date(5 * MIN).toISOString() });
  const before = sent.length;
  pl.next();
  assert.equal(sent.length, before);
  timers.fire();
  assert.deepEqual(sent.at(-1), { type: 'command', command: 'scene', name: 'a.js', params: { k: 1 } });
  assert.equal(pl.status().trial, null);
  assert.equal(timers.last().ms, 2 * MIN);
});

test('endTrial termina subito; prova su una scena che non c\'è: errore', () => {
  const { pl, sent, timers } = setup({}, ['a.js', 'b.js']);
  pl.start();
  pl.trial('b.js', {});
  assert.equal(pl.endTrial(), true);
  assert.equal(pl.endTrial(), false);
  assert.equal(sent.at(-1).name, 'a.js');
  assert.equal(timers.pending(), 1);
  assert.throws(() => pl.trial('x.js', {}), /scena non trovata/);
});

test('setConfig: nuova playlist; parametri cambiati della voce in corso inviati subito', () => {
  const { pl, sent } = setup({ items: [{ scene: 'a.js', params: { k: 1 } }, { scene: 'b.js' }] }, ['a.js', 'b.js']);
  pl.start();
  pl.setConfig(resolvePlaylist({ items: [{ scene: 'a.js', params: { k: 5 } }, { scene: 'b.js' }] }));
  assert.deepEqual(sent.at(-1), { type: 'command', command: 'scene', name: 'a.js', params: { k: 5 } });
  const before = sent.length;
  pl.setConfig(resolvePlaylist({ items: [{ scene: 'a.js', params: { k: 5 } }, { scene: 'b.js', minutes: 9 }] }));
  assert.equal(sent.length, before); // voce in corso uguale: niente da mandare
  pl.setConfig(resolvePlaylist({ items: [{ scene: 'b.js' }] }));
  assert.equal(sent.at(-1).name, 'b.js');
});

test('stop cancella anche la prova', () => {
  const { pl, timers } = setup({}, ['a.js']);
  pl.start();
  pl.trial('a.js', {});
  pl.stop();
  assert.equal(timers.pending(), 0);
  assert.equal(pl.status().trial, null);
});

test('setConfig con una scena scelta a mano ancora disponibile: la scena resta, cambia solo la playlist', () => {
  const { pl, sent, timers } = setup({ items: [{ scene: 'a.js', minutes: 1 }, { scene: 'b.js', minutes: 2 }, { scene: 'c.js', minutes: 3 }] }, ['a.js', 'b.js', 'c.js']);
  pl.start();
  pl.show('c.js');
  const before = sent.length;
  const armed = timers.last();
  pl.setConfig(resolvePlaylist({ items: [{ scene: 'b.js', minutes: 4 }, { scene: 'a.js' }] }));
  assert.equal(sent.length, before);
  assert.equal(pl.status().scene, 'c.js');
  assert.equal(pl.status().shown, true);
  assert.equal(timers.last(), armed); // la sua durata non riparte
  timers.fire();
  assert.equal(sent.at(-1).name, 'a.js'); // poi si riprende con la nuova playlist
});

test('setConfig con una scena scelta a mano non più disponibile: si passa alla playlist', () => {
  const { pl, sent, list } = setup({ items: [{ scene: 'a.js' }, { scene: 'b.js' }] }, ['a.js', 'b.js', 'c.js']);
  pl.start();
  pl.show('c.js');
  list.scenes = ['a.js', 'b.js'];
  pl.setConfig(resolvePlaylist({ items: [{ scene: 'b.js' }] }));
  assert.equal(sent.at(-1).name, 'b.js');
  assert.equal(pl.status().shown, false);
});
