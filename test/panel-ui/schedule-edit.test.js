import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  weekdayOf, programOf, monthGrid, shiftMonth, assignDay, usage, addProgram, renameProgram, deleteProgram,
  setDefault, setChanges, parseFrom, formatFrom, localMinutes, changeMinutes, barSegments, programColors, WEEKDAY_EVERY,
} from '../../panel/schedule-edit.js';
import { makeState } from './fixtures.js';

const base = () => makeState().schedule.config;

test('giorno della settimana e programma del giorno: data, poi giorno della settimana, poi predefinito', () => {
  assert.equal(weekdayOf('2026-10-26'), 'mon');
  assert.equal(weekdayOf('2026-11-01'), 'sun');
  const s = { ...base(), weekdays: { sun: 'Evento' }, dates: { '2026-10-28': 'Evento' } };
  assert.equal(programOf(s, '2026-10-27'), 'Normale');
  assert.equal(programOf(s, '2026-10-28'), 'Evento');
  assert.equal(programOf(s, '2026-11-01'), 'Evento');
  assert.equal(WEEKDAY_EVERY.sun, 'tutte le domeniche');
  assert.equal(WEEKDAY_EVERY.mon, 'tutti i lunedì');
});

test('calendario del mese: settimane da lunedì, celle vuote fuori dal mese; mese prima e dopo', () => {
  const weeks = monthGrid('2026-11'); // 1/11/2026 è domenica
  assert.equal(weeks[0].length, 7);
  assert.deepEqual(weeks[0].slice(0, 6), [null, null, null, null, null, null]);
  assert.equal(weeks[0][6], '2026-11-01');
  assert.equal(weeks.at(-1).filter(Boolean).at(-1), '2026-11-30');
  assert.equal(weeks.flat().filter(Boolean).length, 30);
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});

test('assegnare un giorno: solo quel giorno o tutti i giorni della settimana; il predefinito non lascia voci inutili', () => {
  let s = assignDay(base(), '2026-10-31', 'Evento', 'day');
  assert.deepEqual(s.dates, { '2026-10-31': 'Evento' });
  s = assignDay(s, '2026-10-31', 'Normale', 'day');
  assert.deepEqual(s.dates, {});
  s = assignDay(base(), '2026-11-01', 'Evento', 'weekday');
  assert.deepEqual(s.weekdays, { sun: 'Evento' });
  // con le domeniche su Evento, una domenica normale ha bisogno di una data esplicita
  s = assignDay(s, '2026-11-08', 'Normale', 'day');
  assert.deepEqual(s.dates, { '2026-11-08': 'Normale' });
  s = assignDay(s, '2026-11-08', 'Normale', 'weekday');
  assert.deepEqual([s.weekdays, s.dates], [{}, {}]);
  assert.deepEqual(base().dates, {}); // l'originale non cambia
});

test('programmi: aggiungere, rinominare (anche nel calendario), predefinito, eliminare solo se non usato', () => {
  let s = addProgram(base(), '  Festa ', 'Normale');
  assert.deepEqual(s.programs.Festa, base().programs.Normale);
  assert.throws(() => addProgram(s, 'Festa'), /esiste già/);
  assert.throws(() => addProgram(s, ''), /da 1 a 40/);
  s = assignDay(s, '2026-12-31', 'Festa', 'day');
  s = { ...s, weekdays: { sat: 'Festa' } };
  s = renameProgram(s, 'Festa', 'Capodanno');
  assert.ok(s.programs.Capodanno && !s.programs.Festa);
  assert.deepEqual([s.dates['2026-12-31'], s.weekdays.sat], ['Capodanno', 'Capodanno']);
  assert.deepEqual(usage(s, 'Capodanno'), { isDefault: false, weekdays: ['sat'], dates: ['2026-12-31'] });
  assert.throws(() => deleteProgram(s, 'Capodanno'), /usato nel calendario/);
  assert.throws(() => deleteProgram(s, 'Normale'), /predefinito/);
  assert.deepEqual(Object.keys(deleteProgram(s, 'Evento').programs), ['Normale', 'Capodanno']);
  s = setDefault(s, 'Evento');
  assert.equal(s.default, 'Evento');
  s = setChanges(s, 'Evento', [{ from: '08:00', brightness: 0.5 }]);
  assert.deepEqual(s.programs.Evento, [{ from: '08:00', brightness: 0.5 }]);
  assert.throws(() => renameProgram(s, 'Evento', 'Normale'), /esiste già/);
});

test('"from" scomposto e ricomposto; minuti del giorno con alba e tramonto', () => {
  assert.deepEqual(parseFrom('07:30'), { kind: 'clock', time: '07:30', offset: 0 });
  assert.deepEqual(parseFrom('sunset+30'), { kind: 'sunset', time: null, offset: 30 });
  assert.deepEqual(parseFrom('sunrise-15'), { kind: 'sunrise', time: null, offset: -15 });
  assert.equal(formatFrom({ kind: 'clock', time: '07:30', offset: 0 }), '07:30');
  assert.equal(formatFrom({ kind: 'sunset', time: null, offset: 0 }), 'sunset');
  assert.equal(formatFrom({ kind: 'sunrise', time: null, offset: -15 }), 'sunrise-15');
  assert.equal(localMinutes('2026-10-26T16:31:00.000Z', 'Europe/Rome'), 17 * 60 + 31);
  const sun = { sunrise: 6 * 60 + 50, sunset: 17 * 60 + 31 };
  assert.equal(changeMinutes('07:00', sun), 420);
  assert.equal(changeMinutes('sunset+30', sun), 17 * 60 + 61);
  assert.equal(changeMinutes('sunrise', { sunrise: null, sunset: null }), null);
});

test('barra delle 24 ore: prima del primo cambio vale l\'ultimo del giorno', () => {
  assert.deepEqual(barSegments([{ minutes: 420, level: 1 }, { minutes: 1380, level: 0.25 }]), [
    { start: 0, end: 420, level: 0.25 },
    { start: 420, end: 1380, level: 1 },
    { start: 1380, end: 1440, level: 0.25 },
  ]);
  assert.deepEqual(barSegments([{ minutes: 0, level: null }]), [{ start: 0, end: 1440, level: null }]);
  assert.deepEqual(barSegments([]), [{ start: 0, end: 1440, level: 1 }]);
  assert.deepEqual(barSegments([{ minutes: null, level: 1 }, { minutes: 600, level: 0.5 }]), [
    { start: 0, end: 600, level: 0.5 }, { start: 600, end: 1440, level: 0.5 },
  ]);
  const colors = programColors(base());
  assert.match(colors.Normale, /^#[0-9a-f]{6}$/);
  assert.notEqual(colors.Normale, colors.Evento);
});
