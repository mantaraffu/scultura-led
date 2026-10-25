import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSchedule, stateAt, changeStarts, localParts, clockMinutes, DEFAULT_SCHEDULE,
  programFor, upcoming, nextDifferent, dayView, pruneDates, localToMs, addDays,
} from '../../server/scheduler/schedule.js';

const NORMALE = [
  { from: '07:00', brightness: 1 },
  { from: 'sunset', brightness: 0.4 },
  { from: '23:00', brightness: 0.25 },
  { from: '01:00', blackout: true },
];
const sched = resolveSchedule({ programs: { Normale: NORMALE }, default: 'Normale' });
const at = (iso, s = sched) => stateAt(s, Date.parse(iso));

test('inverno (UTC+1): giorno, tramonto, sera, passaggio della mezzanotte, spenta, mattino', () => {
  assert.equal(at('2026-12-21T11:00:00Z').brightness, 1); // 12:00
  assert.equal(at('2026-12-21T17:00:00Z').brightness, 0.4); // 18:00, dopo il tramonto
  assert.equal(at('2026-12-21T22:30:00Z').brightness, 0.25); // 23:30
  assert.equal(at('2026-12-21T23:30:00Z').brightness, 0.25); // 00:30 del 22: cambio delle 23 del giorno prima
  assert.deepEqual(at('2026-12-22T02:00:00Z'), { program: 'Normale', change: 3, from: '01:00', brightness: null, blackout: true });
  assert.deepEqual(at('2026-12-22T06:30:00Z'), { program: 'Normale', change: 0, from: '07:00', brightness: 1, blackout: false });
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
  const winter = changeStarts(sched, sched.programs.Normale, '2026-12-21')[1];
  const summer = changeStarts(sched, sched.programs.Normale, '2026-06-21')[1];
  assert.ok(winter >= 16 * 60 + 30 && winter <= 17 * 60 + 30, `inverno ${winter}`);
  assert.ok(summer >= 20 * 60 + 30 && summer <= 21 * 60 + 30, `estate ${summer}`);
  const offset = resolveSchedule({
    programs: {
      P: [
        { from: 'sunset', brightness: 1 }, { from: 'sunset+30', brightness: 0.5 },
        { from: 'sunrise', brightness: 0.7 }, { from: 'sunrise-15', brightness: 0.6 },
      ],
    },
    default: 'P',
  });
  const [s, s30, r, r15] = changeStarts(offset, offset.programs.P, '2026-06-21');
  assert.equal(s30 - s, 30);
  assert.equal(r - r15, 15);
});

test('a pari ora vince il cambio che viene dopo nel programma', () => {
  const s = resolveSchedule({ timezone: 'UTC', programs: { P: [{ from: '10:00', brightness: 0.1 }, { from: '10:00', brightness: 0.9 }] }, default: 'P' });
  assert.equal(stateAt(s, Date.parse('2026-01-01T11:00:00Z')).brightness, 0.9);
});

test('programma del giorno: prima la data, poi il giorno della settimana, poi il predefinito', () => {
  const s = resolveSchedule({
    timezone: 'UTC',
    programs: {
      Normale: [{ from: '00:00', brightness: 1 }],
      Weekend: [{ from: '00:00', brightness: 0.5 }],
      Evento: [{ from: '20:00', brightness: 0.8 }],
    },
    default: 'Normale',
    weekdays: { sat: 'Weekend', sun: 'Weekend' },
    dates: { '2026-10-31': 'Evento' },
  });
  assert.equal(programFor(s, '2026-10-28'), 'Normale'); // mercoledì
  assert.equal(programFor(s, '2026-10-25'), 'Weekend'); // domenica
  assert.equal(programFor(s, '2026-10-31'), 'Evento'); // sabato, ma la data vince
  // 31/10 alle 10: Evento non è ancora iniziato, continua l'ultimo cambio di venerdì 30 (Normale).
  assert.deepEqual(at('2026-10-31T10:00:00Z', s), { program: 'Normale', change: 0, from: '00:00', brightness: 1, blackout: false });
  assert.equal(at('2026-10-31T21:00:00Z', s).program, 'Evento');
  assert.equal(at('2026-11-01T00:30:00Z', s).program, 'Weekend'); // domenica: Weekend dalle 00:00
});

test('un evento continua dopo la mezzanotte fino al primo cambio del giorno dopo', () => {
  const s = resolveSchedule({
    timezone: 'UTC',
    programs: { Normale: [{ from: '07:00', brightness: 0.5 }, { from: '01:00', blackout: true }], Evento: [{ from: '22:00', brightness: 1 }] },
    default: 'Normale',
    dates: { '2026-12-31': 'Evento' },
  });
  assert.equal(at('2027-01-01T00:30:00Z', s).brightness, 1);
  assert.equal(at('2027-01-01T00:30:00Z', s).program, 'Evento');
  assert.equal(at('2027-01-01T01:30:00Z', s).blackout, true);
});

test('formato del piano 4 (bands): diventa il programma "Normale"', () => {
  const s = resolveSchedule({ timezone: 'UTC', bands: [{ from: '00:00', brightness: 0.5 }] });
  assert.deepEqual(s.programs, { Normale: [{ from: '00:00', brightness: 0.5 }] });
  assert.equal(s.default, 'Normale');
  assert.equal('bands' in s, false);
});

test('localToMs: inverso di localParts, anche con l\'ora legale; addDays', () => {
  assert.equal(localToMs('2026-12-21', 7 * 60, 'Europe/Rome'), Date.parse('2026-12-21T06:00:00Z'));
  assert.equal(localToMs('2026-06-21', 7 * 60, 'Europe/Rome'), Date.parse('2026-06-21T05:00:00Z'));
  assert.equal(localToMs('2026-10-25', 7 * 60, 'Europe/Rome'), Date.parse('2026-10-25T06:00:00Z'));
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('upcoming e nextDifferent: prossimi cambi e prossimo cambio di stato', () => {
  const s = resolveSchedule({
    timezone: 'UTC',
    programs: { N: [{ from: '08:00', brightness: 1 }, { from: '12:00', brightness: 1 }, { from: '20:00', brightness: 0.3 }] },
    default: 'N',
  });
  const t = Date.parse('2026-01-01T10:00:00Z');
  const list = upcoming(s, t);
  assert.equal(list[0].at, Date.parse('2026-01-01T12:00:00Z'));
  assert.equal(list[1].at, Date.parse('2026-01-01T20:00:00Z'));
  assert.equal(list[2].at, Date.parse('2026-01-02T08:00:00Z'));
  const n = nextDifferent(s, t);
  assert.equal(n.at, Date.parse('2026-01-01T20:00:00Z'));
  assert.equal(n.brightness, 0.3);
  assert.equal(nextDifferent(resolveSchedule({ timezone: 'UTC' }), t), null); // sempre al 100%
});

test('dayView: programma di oggi con i cambi in ore effettive, alba e tramonto', () => {
  const v = dayView(sched, Date.parse('2026-12-21T11:00:00Z'));
  assert.equal(v.date, '2026-12-21');
  assert.equal(v.program, 'Normale');
  assert.deepEqual(v.changes.map((c) => c.from), ['01:00', '07:00', 'sunset', '23:00']);
  assert.equal(v.changes[1].at, '2026-12-21T06:00:00.000Z');
  assert.ok(Date.parse(v.sunset) > Date.parse('2026-12-21T15:30:00Z') && Date.parse(v.sunset) < Date.parse('2026-12-21T16:30:00Z'), v.sunset);
  assert.ok(Date.parse(v.sunrise) < Date.parse(v.sunset));
});

test('pruneDates: toglie le date più vecchie di 7 giorni', () => {
  const s = resolveSchedule({
    timezone: 'UTC', programs: { N: [{ from: '00:00', brightness: 1 }] }, default: 'N',
    dates: { '2026-10-01': 'N', '2026-10-20': 'N', '2026-11-01': 'N' },
  });
  assert.deepEqual(Object.keys(pruneDates(s, '2026-10-25').dates), ['2026-10-20', '2026-11-01']);
  assert.equal(Object.keys(s.dates).length, 3); // l'originale non cambia
});

test('localParts e clockMinutes', () => {
  assert.deepEqual(localParts(Date.parse('2026-12-31T23:30:00Z'), 'Europe/Rome'), { date: '2027-01-01', minutes: 30 });
  assert.equal(clockMinutes('04:00'), 240);
  assert.equal(clockMinutes('4:00'), null);
  assert.equal(clockMinutes('24:00'), null);
});

test('predefiniti: programma "Normale" al 100% tutto il giorno, riavvio di Chrome alle 04:00', () => {
  const s = resolveSchedule({});
  assert.deepEqual(s, DEFAULT_SCHEDULE);
  assert.deepEqual(stateAt(s, Date.parse('2026-05-01T03:00:00Z')), { program: 'Normale', change: 0, from: '00:00', brightness: 1, blackout: false });
});

test('file sbagliati: messaggi chiari', () => {
  const bad = (raw, re) => assert.throws(() => resolveSchedule(raw), re);
  bad({ timezone: 'Marte/Base' }, /fuso orario/);
  bad({ timezone: 3 }, /fuso orario/);
  bad({ latitude: 100 }, /latitude/);
  bad({ bands: [] }, /programma "Normale": serve almeno un cambio/);
  bad({ programs: {} }, /almeno un programma/);
  bad({ programs: { N: [{ from: '7:00', brightness: 1 }] }, default: 'N' }, /programma "N", cambio 1: from/);
  bad({ programs: { N: [{ from: 'noon', brightness: 1 }] }, default: 'N' }, /cambio 1: from/);
  bad({ programs: { N: [{ from: '07:00' }] }, default: 'N' }, /cambio 1: serve brightness/);
  bad({ programs: { N: [{ from: '07:00', brightness: 1, blackout: true }] }, default: 'N' }, /serve brightness/);
  bad({ programs: { N: [{ from: '07:00', brightness: 1.5 }] }, default: 'N' }, /brightness da 0 a 1/);
  bad({ programs: { N: [{ from: '07:00', brightness: 1 }] }, default: 'X' }, /default: programma "X" inesistente/);
  bad({ weekdays: { lun: 'Normale' } }, /weekdays: giorno "lun"/);
  bad({ weekdays: { mon: 'X' } }, /weekdays\.mon: programma "X" inesistente/);
  bad({ dates: { '2026-13-01': 'Normale' } }, /dates: data "2026-13-01"/);
  bad({ dates: { '2026-10-31': 'X' } }, /dates\.2026-10-31: programma "X" inesistente/);
  bad({ programs: { '': [{ from: '00:00', brightness: 1 }] }, default: '' }, /nome di programma/);
  bad({ restartChromeAt: '4' }, /restartChromeAt/);
  assert.equal(resolveSchedule({ restartChromeAt: null }).restartChromeAt, null);
});
