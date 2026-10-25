import SunCalc from 'suncalc';

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SUN = /^(sunrise|sunset)(?:([+-])(\d{1,3}))?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export const DEFAULT_SCHEDULE = {
  timezone: 'Europe/Rome',
  latitude: 40.7259,
  longitude: 8.5557,
  programs: { Normale: [{ from: '00:00', brightness: 1 }] },
  default: 'Normale',
  weekdays: {},
  dates: {},
  restartChromeAt: '04:00',
};

export function clockMinutes(text) {
  const m = CLOCK.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const validDate = (d) => DATE.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().startsWith(d);

function resolveChanges(list, where) {
  if (!Array.isArray(list) || list.length === 0) throw new Error(`${where}: serve almeno un cambio`);
  return list.map((c, i) => {
    const at = `${where}, cambio ${i + 1}`;
    if (typeof c?.from !== 'string' || (!CLOCK.test(c.from) && !SUN.test(c.from))) {
      throw new Error(`${at}: from deve essere "HH:MM", "sunrise" o "sunset" (anche "sunset+30")`);
    }
    const blackout = c.blackout === true;
    if (blackout === (c.brightness !== undefined)) throw new Error(`${at}: serve brightness (0–1) oppure blackout: true`);
    if (blackout) return { from: c.from, blackout: true };
    if (!Number.isFinite(c.brightness) || c.brightness < 0 || c.brightness > 1) throw new Error(`${at}: brightness da 0 a 1`);
    return { from: c.from, brightness: c.brightness };
  });
}

export function resolveSchedule(raw = {}) {
  // Formato del piano 4: una sola lista di fasce, che diventa il programma "Normale".
  const { bands, ...rest } = raw;
  const legacy = bands !== undefined && raw.programs === undefined;
  const s = { ...DEFAULT_SCHEDULE, ...rest, ...(legacy ? { programs: { Normale: bands }, default: 'Normale' } : {}) };
  if (typeof s.timezone !== 'string') throw new Error('orari: fuso orario mancante (es. "Europe/Rome")');
  try {
    new Intl.DateTimeFormat('it-IT', { timeZone: s.timezone });
  } catch {
    throw new Error(`orari: fuso orario sconosciuto "${s.timezone}"`);
  }
  if (!Number.isFinite(s.latitude) || Math.abs(s.latitude) > 90) throw new Error('orari: latitude da -90 a 90');
  if (!Number.isFinite(s.longitude) || Math.abs(s.longitude) > 180) throw new Error('orari: longitude da -180 a 180');
  if (!isObject(s.programs) || Object.keys(s.programs).length === 0) throw new Error('orari: serve almeno un programma');
  const programs = {};
  for (const [name, list] of Object.entries(s.programs)) {
    if (name.trim() === '' || name.length > 40) throw new Error(`orari: nome di programma non valido "${name}" (da 1 a 40 caratteri)`);
    programs[name] = resolveChanges(list, `orari: programma "${name}"`);
  }
  const known = (name, where) => {
    if (typeof name !== 'string' || !Object.hasOwn(programs, name)) throw new Error(`${where}: programma "${name}" inesistente`);
    return name;
  };
  known(s.default, 'orari: default');
  if (!isObject(s.weekdays)) throw new Error('orari: weekdays deve essere un oggetto');
  const weekdays = {};
  for (const [day, name] of Object.entries(s.weekdays)) {
    if (!WEEKDAYS.includes(day)) throw new Error(`orari: weekdays: giorno "${day}" sconosciuto (${WEEKDAYS.join(', ')})`);
    weekdays[day] = known(name, `orari: weekdays.${day}`);
  }
  if (!isObject(s.dates)) throw new Error('orari: dates deve essere un oggetto');
  const dates = {};
  for (const date of Object.keys(s.dates).sort()) {
    if (!validDate(date)) throw new Error(`orari: dates: data "${date}" non valida (AAAA-MM-GG)`);
    dates[date] = known(s.dates[date], `orari: dates.${date}`);
  }
  if (s.restartChromeAt !== null && clockMinutes(s.restartChromeAt) === null) {
    throw new Error('orari: restartChromeAt deve essere "HH:MM" oppure null');
  }
  return {
    timezone: s.timezone, latitude: s.latitude, longitude: s.longitude,
    programs, default: s.default, weekdays, dates, restartChromeAt: s.restartChromeAt,
  };
}

const formatters = new Map();

// Data e minuti dalla mezzanotte nell'ora locale di timezone (indipendente dal fuso del Mac).
export function localParts(ms, timezone) {
  let f = formatters.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    formatters.set(timezone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const weekdayOf = (date) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

// Istante (ms) dell'ora locale date + minutes nel fuso timezone.
export function localToMs(date, minutes, timezone) {
  const wanted = Date.parse(`${date}T00:00:00Z`) + minutes * 60000;
  let ms = wanted;
  for (let k = 0; k < 2; k++) {
    const p = localParts(ms, timezone);
    ms += wanted - (Date.parse(`${p.date}T00:00:00Z`) + p.minutes * 60000);
  }
  return ms;
}

// Programma di un giorno: data, poi giorno della settimana, poi predefinito.
export function programFor(schedule, date) {
  return schedule.dates[date] ?? schedule.weekdays[weekdayOf(date)] ?? schedule.default;
}

const sunTimes = (schedule, date) => SunCalc.getTimes(new Date(`${date}T12:00:00Z`), schedule.latitude, schedule.longitude);

// Minuto d'inizio di ogni cambio nel giorno date (AAAA-MM-GG); null se il sole non sorge o non tramonta.
export function changeStarts(schedule, changes, date) {
  let sun = null;
  return changes.map((change) => {
    const clock = clockMinutes(change.from);
    if (clock !== null) return clock;
    const [, event, sign, offset] = SUN.exec(change.from);
    sun ??= sunTimes(schedule, date);
    const instant = sun[event].getTime();
    if (!Number.isFinite(instant)) return null;
    const delta = (sign === '-' ? -1 : 1) * Number(offset ?? 0);
    return Math.min(24 * 60 - 1, Math.max(0, localParts(instant, schedule.timezone).minutes + delta));
  });
}

// Indice del cambio iniziato più tardi entro limit (a pari ora vince quello che viene dopo nel programma).
function latest(starts, limit) {
  let best = null;
  starts.forEach((start, i) => {
    if (start === null || start > limit) return;
    if (best === null || start >= starts[best]) best = i;
  });
  return best;
}

const describeChange = (program, i, c) => ({
  program, change: i, from: c.from, brightness: c.blackout ? null : c.brightness, blackout: c.blackout === true,
});

// Stato all'istante ms: l'ultimo cambio iniziato oggi, altrimenti l'ultimo del giorno prima (anche di un altro programma).
export function stateAt(schedule, ms) {
  const { date, minutes } = localParts(ms, schedule.timezone);
  for (const [day, limit] of [[date, minutes], [addDays(date, -1), 24 * 60]]) {
    const program = programFor(schedule, day);
    const changes = schedule.programs[program];
    const i = latest(changeStarts(schedule, changes, day), limit);
    if (i !== null) return describeChange(program, i, changes[i]);
  }
  return { program: null, change: null, from: null, brightness: 1, blackout: false };
}

// Cambi previsti dopo ms, oggi e nei days giorni seguenti, in ordine di tempo.
export function upcoming(schedule, ms, days = 2) {
  const { date } = localParts(ms, schedule.timezone);
  const out = [];
  for (let k = 0; k <= days; k++) {
    const day = addDays(date, k);
    const program = programFor(schedule, day);
    const changes = schedule.programs[program];
    changeStarts(schedule, changes, day).forEach((minutes, i) => {
      if (minutes === null) return;
      const at = localToMs(day, minutes, schedule.timezone);
      if (at > ms) out.push({ at, ...describeChange(program, i, changes[i]) });
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

// Primo cambio previsto che modifica davvero luminosità o spegnimento.
export function nextDifferent(schedule, ms) {
  const now = stateAt(schedule, ms);
  for (const c of upcoming(schedule, ms)) {
    const s = stateAt(schedule, c.at);
    if (s.blackout !== now.blackout || s.brightness !== now.brightness) return { at: c.at, ...s };
  }
  return null;
}

const isoOf = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : null);

// La giornata di ms per il pannello: programma, cambi in ore effettive, alba e tramonto.
export function dayView(schedule, ms) {
  const { date } = localParts(ms, schedule.timezone);
  const program = programFor(schedule, date);
  const changes = schedule.programs[program];
  const starts = changeStarts(schedule, changes, date);
  const sun = sunTimes(schedule, date);
  const list = changes.map((c, i) => ({ ...c, at: starts[i] === null ? null : isoOf(localToMs(date, starts[i], schedule.timezone)) }));
  list.sort((a, b) => (a.at === null) - (b.at === null) || String(a.at).localeCompare(String(b.at)));
  return { date, program, changes: list, sunrise: isoOf(sun.sunrise.getTime()), sunset: isoOf(sun.sunset.getTime()) };
}

// Copia degli orari senza le date più vecchie di keepDays rispetto a today.
export function pruneDates(schedule, today, keepDays = 7) {
  const oldest = addDays(today, -keepDays);
  return { ...schedule, dates: Object.fromEntries(Object.entries(schedule.dates).filter(([d]) => d >= oldest)) };
}
