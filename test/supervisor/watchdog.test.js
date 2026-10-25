import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWatchdog } from '../../server/supervisor/watchdog.js';

const S = 1000;
const MIN = 60 * S;
const good = { fps: 60, frameErrors: { count: 0 }, scene: 'a.js', blackout: false, testPattern: null };
const act = (r) => r?.action ?? null;

// Heartbeat sani ogni secondo da `from` a `to` compresi, con tick.
function healthy(w, from, to, msg = good) {
  for (let t = from; t <= to; t += S) {
    w.beat(msg, t);
    assert.equal(act(w.tick(t)), null, `t=${t}`);
  }
}

test('heartbeat sani: nessuna azione', () => {
  const w = createWatchdog();
  w.chromeStarted(0);
  healthy(w, S, 120 * S);
});

test('Chrome appena avviato: 30 s di tolleranza, poi ricarica', () => {
  const w = createWatchdog();
  w.chromeStarted(0);
  assert.equal(w.tick(29 * S), null);
  assert.deepEqual(w.tick(30 * S), { action: 'reload', reason: 'nessun heartbeat sano dopo l\'avvio di Chrome' });
});

test('silenzio: ricarica dopo 10 s, riavvio di Chrome 15 s dopo la ricarica', () => {
  const w = createWatchdog();
  w.chromeStarted(0);
  healthy(w, S, S);
  assert.equal(w.tick(10 * S), null);
  assert.equal(act(w.tick(11 * S)), 'reload');
  assert.equal(w.tick(25 * S), null);
  assert.deepEqual(w.tick(26 * S), { action: 'restart', reason: 'nessun heartbeat sano 15 s dopo la ricarica' });
  // Riavvio in corso: di nuovo 30 s di tolleranza.
  assert.equal(w.tick(50 * S), null);
});

test('la ricarica funziona: gli heartbeat ripartono e non si riavvia niente', () => {
  const w = createWatchdog();
  w.chromeStarted(0);
  healthy(w, S, S);
  assert.equal(act(w.tick(11 * S)), 'reload');
  healthy(w, 14 * S, 120 * S);
});

test('fps 0 e frame in errore contano come silenzio', () => {
  for (const bad of [{ ...good, fps: 0 }, { ...good, frameErrors: { count: 5 } }, { scene: 'a.js' }]) {
    const w = createWatchdog();
    w.chromeStarted(0);
    healthy(w, S, S);
    for (let t = 2 * S; t < 11 * S; t += S) {
      w.beat(bad, t);
      assert.equal(w.tick(t), null);
    }
    w.beat(bad, 11 * S);
    assert.equal(act(w.tick(11 * S)), 'reload');
  }
});

test('3 riavvii in 10 minuti: al quarto si riavvia il Mac, poi al massimo uno all\'ora', () => {
  const w = createWatchdog();
  w.chromeStarted(0);
  assert.equal(act(w.crashed(1 * S)), 'restart');
  assert.equal(act(w.crashed(2 * S)), 'restart');
  assert.equal(act(w.crashed(3 * S)), 'restart');
  assert.deepEqual(w.crashed(4 * S), { action: 'reboot', reason: '3 riavvii di Chrome in 10 minuti' });
  // Il Mac non si è riavviato (o è ripartito ma il problema resta): entro un'ora solo Chrome.
  for (let t = 5 * S; t < 12 * S; t += S) assert.equal(act(w.crashed(t)), 'restart');
  assert.equal(w.status(12 * S).lastReboot, 4 * S);
  const later = 4 * S + 60 * MIN;
  assert.equal(act(w.crashed(later - 3 * S)), 'restart');
  assert.equal(act(w.crashed(later - 2 * S)), 'restart');
  assert.equal(act(w.crashed(later - 1 * S)), 'restart');
  assert.equal(act(w.crashed(later)), 'reboot');
});

test('riavvii lontani nel tempo non portano al riavvio del Mac', () => {
  const w = createWatchdog();
  w.chromeStarted(0);
  for (let k = 0; k < 10; k++) assert.equal(act(w.crashed(k * 4 * MIN)), 'restart');
});

test('lastReboot (dal file di stato) vale come ultimo riavvio', () => {
  const w = createWatchdog({ lastReboot: 0 });
  w.chromeStarted(0);
  for (const t of [10, 11, 12, 13]) assert.equal(act(w.crashed(t * S)), 'restart');
  assert.equal(w.status(13 * S).lastReboot, 0);
});

test('nessuna scena vera per 5 minuti: una ricarica, poi al massimo ogni 30 minuti; blackout e pattern esclusi', () => {
  const fallback = { ...good, scene: 'fallback' };
  const w = createWatchdog();
  w.chromeStarted(0);
  healthy(w, S, 300 * S, fallback); // senza scena dal secondo 1
  w.beat(fallback, 301 * S);
  assert.deepEqual(w.tick(301 * S), { action: 'reload', reason: 'nessuna scena da 5 minuti' });
  healthy(w, 302 * S, 1500 * S, fallback);

  const quiet = createWatchdog();
  quiet.chromeStarted(0);
  healthy(quiet, S, 900 * S, { ...good, scene: null, blackout: true });
  healthy(quiet, 901 * S, 1800 * S, { ...good, scene: null, testPattern: 'columns' });
});

test('status', () => {
  const w = createWatchdog();
  w.chromeStarted(5);
  w.beat(good, 7);
  assert.deepEqual(w.status(8), { startedAt: 5, lastHealthy: 7, restartsRecent: 0, lastReboot: null });
});

test('orologio indietro di un\'ora: il silenzio si nota dopo 10 s, non dopo un\'ora', () => {
  const w = createWatchdog();
  w.chromeStarted(0);
  healthy(w, S, 100 * S);
  const j = 100 * S - 60 * MIN;
  assert.equal(w.tick(j + 1 * S), null); // il tick vede il salto e sposta i tempi
  assert.equal(w.tick(j + 10 * S), null);
  assert.equal(act(w.tick(j + 11 * S)), 'reload');
});

test('orologio indietro: i riavvii prima del salto non portano a un falso riavvio del Mac', () => {
  const w = createWatchdog();
  w.chromeStarted(0);
  for (const t of [1, 2, 3]) assert.equal(act(w.crashed(t * S)), 'restart');
  const j = 3 * S - 60 * MIN;
  w.tick(j); // il tick di ogni secondo vede il salto
  assert.equal(act(w.crashed(j + 11 * MIN)), 'restart');
});

test('orologio indietro: i riavvii recenti restano contati dopo lo spostamento', () => {
  const w = createWatchdog();
  w.chromeStarted(0);
  for (const t of [1, 2, 3]) assert.equal(act(w.crashed(t * S)), 'restart');
  const j = 3 * S - 60 * MIN;
  w.tick(j);
  assert.equal(act(w.crashed(j + 1 * MIN)), 'reboot');
});

test('lastReboot nel futuro (orologio sbagliato) viene riportato a t', () => {
  const w = createWatchdog({ lastReboot: 10 * 60 * MIN });
  w.chromeStarted(5 * S);
  assert.equal(w.status(6 * S).lastReboot, 5 * S);
});

test('senza scena: la ricarica si ripete dopo 30 minuti', () => {
  const fallback = { ...good, scene: 'fallback' };
  const w = createWatchdog();
  w.chromeStarted(0);
  healthy(w, S, 300 * S, fallback);
  w.beat(fallback, 301 * S);
  assert.equal(act(w.tick(301 * S)), 'reload');
  healthy(w, 302 * S, 2100 * S, fallback);
  w.beat(fallback, 2101 * S);
  assert.deepEqual(w.tick(2101 * S), { action: 'reload', reason: 'nessuna scena da 5 minuti' });
});
