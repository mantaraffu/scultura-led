// Modifiche agli orari fatte nel pannello (spec del pannello §2): funzioni pure su una copia di schedule.json.
export const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
export const WEEKDAY_NAMES = { mon: 'lunedì', tue: 'martedì', wed: 'mercoledì', thu: 'giovedì', fri: 'venerdì', sat: 'sabato', sun: 'domenica' };
export const WEEKDAY_EVERY = {
  mon: 'tutti i lunedì', tue: 'tutti i martedì', wed: 'tutti i mercoledì', thu: 'tutti i giovedì',
  fri: 'tutti i venerdì', sat: 'tutti i sabati', sun: 'tutte le domeniche',
};
const JS_DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export const weekdayOf = (date) => JS_DAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

// Stessa regola del server: data, poi giorno della settimana, poi predefinito.
export const programOf = (schedule, date) => schedule.dates[date] ?? schedule.weekdays[weekdayOf(date)] ?? schedule.default;

export function monthGrid(month) {
  const [y, m] = month.split('-').map(Number);
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`)];
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

export function shiftMonth(month, delta) {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 7);
}

const copy = (s) => ({ ...s, programs: { ...s.programs }, weekdays: { ...s.weekdays }, dates: { ...s.dates } });

// Programma per un giorno ('day') o per tutti i giorni della settimana di quella data ('weekday').
// Le voci che non cambiano nulla rispetto alla regola generale si tolgono.
export function assignDay(schedule, date, program, mode) {
  const s = copy(schedule);
  delete s.dates[date];
  if (mode === 'weekday') {
    const day = weekdayOf(date);
    if (program === s.default) delete s.weekdays[day];
    else s.weekdays[day] = program;
    return s;
  }
  if (programOf(s, date) !== program) s.dates[date] = program;
  return s;
}

export function usage(schedule, name) {
  return {
    isDefault: schedule.default === name,
    weekdays: Object.entries(schedule.weekdays).filter(([, p]) => p === name).map(([d]) => d),
    dates: Object.entries(schedule.dates).filter(([, p]) => p === name).map(([d]) => d),
  };
}

function checkName(schedule, raw) {
  const name = String(raw ?? '').trim();
  if (name === '' || name.length > 40) throw new Error('il nome deve avere da 1 a 40 caratteri');
  if (Object.hasOwn(schedule.programs, name)) throw new Error(`esiste già un programma "${name}"`);
  return name;
}

export function addProgram(schedule, rawName, copyOf = null) {
  const name = checkName(schedule, rawName);
  const changes = copyOf && schedule.programs[copyOf] ? structuredClone(schedule.programs[copyOf]) : [{ from: '07:00', brightness: 1 }];
  return { ...copy(schedule), programs: { ...schedule.programs, [name]: changes } };
}

export function renameProgram(schedule, from, rawTo) {
  if (String(rawTo ?? '').trim() === from) return schedule;
  const to = checkName(schedule, rawTo);
  const swap = (p) => (p === from ? to : p);
  return {
    ...schedule,
    programs: Object.fromEntries(Object.entries(schedule.programs).map(([k, v]) => [swap(k), v])),
    default: swap(schedule.default),
    weekdays: Object.fromEntries(Object.entries(schedule.weekdays).map(([d, p]) => [d, swap(p)])),
    dates: Object.fromEntries(Object.entries(schedule.dates).map(([d, p]) => [d, swap(p)])),
  };
}

export function deleteProgram(schedule, name) {
  const u = usage(schedule, name);
  if (u.isDefault) throw new Error('è il programma predefinito: scegline prima un altro');
  if (u.weekdays.length > 0 || u.dates.length > 0) throw new Error('è usato nel calendario: togli prima i giorni che lo usano');
  const programs = { ...schedule.programs };
  delete programs[name];
  return { ...copy(schedule), programs };
}

export const setDefault = (schedule, name) => ({ ...copy(schedule), default: name });
export const setChanges = (schedule, name, changes) => ({ ...copy(schedule), programs: { ...schedule.programs, [name]: changes } });

const SUN = /^(sunrise|sunset)(?:([+-])(\d+))?$/;

export function parseFrom(from) {
  const m = SUN.exec(from);
  if (m) return { kind: m[1], time: null, offset: m[2] ? Number(`${m[2]}${m[3]}`) : 0 };
  return { kind: 'clock', time: from, offset: 0 };
}

export function formatFrom({ kind, time, offset }) {
  if (kind === 'clock') return time;
  const o = Math.round(Number(offset) || 0);
  return o === 0 ? kind : `${kind}${o > 0 ? '+' : '-'}${Math.abs(o)}`;
}

const minuteFormats = new Map();

// Minuti dalla mezzanotte di un istante, nell'ora locale di timezone.
export function localMinutes(iso, timezone) {
  if (!iso) return null;
  let f = minuteFormats.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    minuteFormats.set(timezone, f);
  }
  const [h, m] = f.format(new Date(iso)).split(':').map(Number);
  return h * 60 + m;
}

// Minuto di oggi di un cambio, dati alba e tramonto di oggi in minuti (null se il sole non sorge o non tramonta).
export function changeMinutes(from, sun) {
  const p = parseFrom(from);
  if (p.kind === 'clock') {
    const [h, m] = p.time.split(':').map(Number);
    return h * 60 + m;
  }
  const at = sun[p.kind];
  if (at === null || at === undefined) return null;
  return Math.min(24 * 60 - 1, Math.max(0, at + p.offset));
}

// Segmenti della barra delle 24 ore; level = luminosità 0–1 o null (spenta).
export function barSegments(points) {
  const list = points.filter((p) => p.minutes !== null).sort((a, b) => a.minutes - b.minutes);
  if (list.length === 0) return [{ start: 0, end: 24 * 60, level: 1 }];
  const out = [];
  if (list[0].minutes > 0) out.push({ start: 0, end: list[0].minutes, level: list.at(-1).level });
  list.forEach((p, i) => {
    const end = list[i + 1]?.minutes ?? 24 * 60;
    if (end > p.minutes) out.push({ start: p.minutes, end, level: p.level });
  });
  return out;
}

export const PROGRAM_COLORS = ['#f5c542', '#7aa2ff', '#d9483b', '#5cc48a', '#c58cf2', '#f08c4a', '#4fc3d6', '#e86fb0'];

export function programColors(schedule) {
  return Object.fromEntries(Object.keys(schedule.programs).map((name, i) => [name, PROGRAM_COLORS[i % PROGRAM_COLORS.length]]));
}
