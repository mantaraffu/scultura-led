import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSchedule, stateAt, bandStarts, localParts, clockMinutes, DEFAULT_SCHEDULE } from '../../server/scheduler/schedule.js';

const sched = resolveSchedule({
  bands: [
    { from: '07:00', brightness: 1 },
    { from: 'sunset', brightness: 0.4 },
    { from: '23:00', brightness: 0.25 },
    { from: '01:00', blackout: true },
  ],
});
const at = (iso) => stateAt(sched, Date.parse(iso));

test('inverno (UTC+1): giorno, tramonto, sera, passaggio della mezzanotte, blackout, mattino', () => {
  assert.equal(at('2026-12-21T11:00:00Z').brightness, 1); // 12:00
  assert.equal(at('2026-12-21T17:00:00Z').brightness, 0.4); // 18:00, dopo il tramonto
  assert.equal(at('2026-12-21T22:30:00Z').brightness, 0.25); // 23:30
  assert.equal(at('2026-12-21T23:30:00Z').brightness, 0.25); // 00:30 del 22: fascia delle 23 del giorno prima
  assert.deepEqual(at('2026-12-22T02:00:00Z'), { band: 3, from: '01:00', brightness: null, blackout: true }); // 03:00
  assert.deepEqual(at('2026-12-22T06:30:00Z'), { band: 0, from: '07:00', brightness: 1, blackout: false }); // 07:30
});

test('estate (UTC+2): alle 20:00 è ancora giorno, alle 21:45 è dopo il tramonto', () => {
  assert.equal(at('2026-06-21T18:00:00Z').brightness, 1);
  assert.equal(at('2026-06-21T19:45:00Z').brightness, 0.4);
});

test('giorno del cambio d\'ora (25/10/2026): le ore sono quelle di Roma', () => {
  assert.equal(at('2026-10-25T05:30:00Z').blackout, true); // 06:30 ora solare
  assert.equal(at('2026-10-25T06:30:00Z').brightness, 1); // 07:30 ora solare
});

test('tramonto a Sassari: circa 17:00 a dicembre, circa 21:00 a giugno; scarti in minuti', () => {
  const winter = bandStarts(sched, '2026-12-21')[1];
  const summer = bandStarts(sched, '2026-06-21')[1];
  assert.ok(winter >= 16 * 60 + 30 && winter <= 17 * 60 + 30, `inverno ${winter}`);
  assert.ok(summer >= 20 * 60 + 30 && summer <= 21 * 60 + 30, `estate ${summer}`);
  const offset = resolveSchedule({
    bands: [
      { from: 'sunset', brightness: 1 }, { from: 'sunset+30', brightness: 0.5 },
      { from: 'sunrise', brightness: 0.7 }, { from: 'sunrise-15', brightness: 0.6 },
    ],
  });
  const [s, s30, r, r15] = bandStarts(offset, '2026-06-21');
  assert.equal(s30 - s, 30);
  assert.equal(r - r15, 15);
});

test('a pari ora vince la fascia che viene dopo nel file', () => {
  const s = resolveSchedule({ bands: [{ from: '10:00', brightness: 0.1 }, { from: '10:00', brightness: 0.9 }], timezone: 'UTC' });
  assert.equal(stateAt(s, Date.parse('2026-01-01T11:00:00Z')).brightness, 0.9);
});

test('localParts e clockMinutes', () => {
  assert.deepEqual(localParts(Date.parse('2026-12-31T23:30:00Z'), 'Europe/Rome'), { date: '2027-01-01', minutes: 30 });
  assert.equal(clockMinutes('04:00'), 240);
  assert.equal(clockMinutes('4:00'), null);
  assert.equal(clockMinutes('24:00'), null);
});

test('predefiniti: tutto il giorno al 100%, riavvio di Chrome alle 04:00', () => {
  const s = resolveSchedule({});
  assert.deepEqual(s, DEFAULT_SCHEDULE);
  assert.deepEqual(stateAt(s, Date.parse('2026-05-01T03:00:00Z')), { band: 0, from: '00:00', brightness: 1, blackout: false });
});

test('file sbagliati: messaggi chiari', () => {
  const bad = (raw, re) => assert.throws(() => resolveSchedule(raw), re);
  bad({ timezone: 'Marte/Base' }, /fuso orario/);
  bad({ timezone: 3 }, /fuso orario/);
  bad({ latitude: 100 }, /latitude/);
  bad({ bands: [] }, /almeno una fascia/);
  bad({ bands: [{ from: '7:00', brightness: 1 }] }, /fascia 1: from/);
  bad({ bands: [{ from: 'noon', brightness: 1 }] }, /fascia 1: from/);
  bad({ bands: [{ from: '07:00' }] }, /fascia 1: serve brightness/);
  bad({ bands: [{ from: '07:00', brightness: 1, blackout: true }] }, /fascia 1: serve brightness/);
  bad({ bands: [{ from: '07:00', brightness: 1.5 }] }, /fascia 1: brightness da 0 a 1/);
  bad({ restartChromeAt: '4' }, /restartChromeAt/);
  assert.equal(resolveSchedule({ restartChromeAt: null }).restartChromeAt, null);
});
