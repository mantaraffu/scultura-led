import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pct, clock, levelLabel, changeLabel, operaSentence, remaining, ago, alerts } from '../../panel/format.js';
import { makeState } from './fixtures.js';

const TZ = 'Europe/Rome';

test('percentuali, ore di Roma, livelli e cambi in parole', () => {
  assert.equal(pct(0.4), '40%');
  assert.equal(pct(1), '100%');
  assert.equal(clock('2026-10-26T16:31:00.000Z', TZ), '17:31');
  assert.equal(clock('2026-07-01T16:31:00.000Z', TZ), '18:31');
  assert.equal(clock(null, TZ), '—');
  assert.equal(levelLabel({ from: '01:00', blackout: true }), 'spenta');
  assert.equal(levelLabel({ from: '07:00', brightness: 0.25 }), '25%');
  assert.equal(changeLabel('07:00'), 'dalle 07:00');
  assert.equal(changeLabel('sunset'), 'dal tramonto');
  assert.equal(changeLabel('sunset+30'), 'dal tramonto + 30 min');
  assert.equal(changeLabel('sunrise-15'), "dall'alba − 15 min");
});

test('frase dello stato: orari, luminosità a mano, spenta a mano, spenta dagli orari', () => {
  const s = makeState();
  assert.equal(operaSentence(s.opera, TZ), 'Accesa · 100% · fino alle 17:31, poi 40%');
  const manual = makeState({ opera: { origin: 'manual-brightness', brightness: 0.6, manual: { brightness: { value: 0.6, until: '2026-10-26T16:31:00.000Z' } } } }).opera;
  assert.equal(operaSentence(manual, TZ), 'Accesa · 60% · a mano · fino alle 17:31, poi 40%');
  const off = makeState({ opera: { on: false, brightness: null, origin: 'manual-off', until: null, next: null, manual: { off: '2026-10-26T17:03:00.000Z' } } }).opera;
  assert.equal(operaSentence(off, TZ), 'Spenta a mano dalle 18:03');
  const night = makeState({ opera: { on: false, brightness: null, until: '2026-10-27T06:00:00.000Z', next: { program: 'Normale', brightness: 1, blackout: false } } }).opera;
  assert.equal(operaSentence(night, TZ), 'Spenta · fino alle 07:00, poi 100%');
  const always = makeState({ opera: { until: null, next: null } }).opera;
  assert.equal(operaSentence(always, TZ), 'Accesa · 100%');
});

test('tempo rimasto e "da quanto"', () => {
  const now = '2026-10-26T10:00:00.000Z';
  assert.equal(remaining('2026-10-26T10:03:00.000Z', now), 'ancora 3 min');
  assert.equal(remaining('2026-10-26T10:00:20.000Z', now), 'ancora meno di un minuto');
  assert.equal(remaining('2026-10-26T09:59:00.000Z', now), 'sta per cambiare');
  assert.equal(ago('2026-10-26T09:59:30.000Z', now), 'adesso');
  assert.equal(ago('2026-10-26T09:55:00.000Z', now), '5 min fa');
  assert.equal(ago('2026-10-26T07:00:00.000Z', now), '3 h fa');
  assert.equal(ago('2026-10-23T10:00:00.000Z', now), '3 giorni fa');
  assert.equal(ago(null, now), 'mai');
});

test('avvisi: nessuno quando va tutto bene; poi dal più grave, senza termini tecnici', () => {
  assert.deepEqual(alerts(makeState(), TZ), []);
  const bad = makeState({
    opera: { on: false, brightness: null, origin: 'manual-off', manual: { off: '2026-10-26T17:03:00.000Z' } },
    playlist: { status: { trial: { scene: 'orbita.js', params: {}, endsAt: '2026-10-26T10:05:00.000Z' } } },
    renderer: { lastHeartbeat: '2026-10-26T09:58:00.000Z' },
    vx400: { connected: false },
    supervisor: { restartsRecent: 2 },
    sources: [{ name: 'widata', ok: false, failures: 3, lastSuccess: null, lastError: 'timeout' }],
  });
  const list = alerts(bad, TZ);
  assert.deepEqual(list.map((a) => a.kind), ['off', 'trial', 'renderer', 'vx400', 'chrome', 'data']);
  assert.equal(list[0].level, 'danger');
  assert.equal(list[0].text, 'Opera spenta a mano dalle 18:03');
  for (const a of list) assert.doesNotMatch(a.text, /VX400|Chrome|heartbeat|fps/);
  assert.deepEqual(alerts(makeState({ vx400: { enabled: false, connected: false }, supervisor: { enabled: false } }), TZ), []);
  assert.equal(alerts(makeState({ renderer: null }), TZ)[0].kind, 'renderer');
});

test('avvisi: immagine di prova sull\'opera, subito dopo la prova', () => {
  const s = makeState({
    renderer: { testPattern: 'columns' },
    playlist: { status: { trial: { scene: 'orbita.js', params: {}, endsAt: '2026-10-26T10:05:00.000Z' } } },
    vx400: { connected: false },
  });
  const list = alerts(s, TZ);
  assert.deepEqual(list.map((a) => a.kind), ['trial', 'pattern', 'vx400']);
  assert.deepEqual(list[1], { kind: 'pattern', level: 'warn', text: "Sull'opera c'è un'immagine di prova" });
});
