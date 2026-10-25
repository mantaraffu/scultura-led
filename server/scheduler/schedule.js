import SunCalc from 'suncalc';

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SUN = /^(sunrise|sunset)(?:([+-])(\d{1,3}))?$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_SCHEDULE = {
  timezone: 'Europe/Rome',
  latitude: 40.7259,
  longitude: 8.5557,
  bands: [{ from: '00:00', brightness: 1 }],
  restartChromeAt: '04:00',
};

export function clockMinutes(text) {
  const m = CLOCK.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

export function resolveSchedule(raw = {}) {
  const s = { ...DEFAULT_SCHEDULE, ...raw };
  if (typeof s.timezone !== 'string') throw new Error('orari: fuso orario mancante (es. "Europe/Rome")');
  try {
    new Intl.DateTimeFormat('it-IT', { timeZone: s.timezone });
  } catch {
    throw new Error(`orari: fuso orario sconosciuto "${s.timezone}"`);
  }
  if (!Number.isFinite(s.latitude) || Math.abs(s.latitude) > 90) throw new Error('orari: latitude da -90 a 90');
  if (!Number.isFinite(s.longitude) || Math.abs(s.longitude) > 180) throw new Error('orari: longitude da -180 a 180');
  if (!Array.isArray(s.bands) || s.bands.length === 0) throw new Error('orari: serve almeno una fascia in bands');
  const bands = s.bands.map((b, i) => {
    const where = `orari: fascia ${i + 1}`;
    if (typeof b?.from !== 'string' || (!CLOCK.test(b.from) && !SUN.test(b.from))) {
      throw new Error(`${where}: from deve essere "HH:MM", "sunrise" o "sunset" (anche "sunset+30")`);
    }
    const blackout = b.blackout === true;
    if (blackout === (b.brightness !== undefined)) throw new Error(`${where}: serve brightness (0–1) oppure blackout: true`);
    if (blackout) return { from: b.from, blackout: true };
    if (!Number.isFinite(b.brightness) || b.brightness < 0 || b.brightness > 1) throw new Error(`${where}: brightness da 0 a 1`);
    return { from: b.from, brightness: b.brightness };
  });
  if (s.restartChromeAt !== null && clockMinutes(s.restartChromeAt) === null) {
    throw new Error('orari: restartChromeAt deve essere "HH:MM" oppure null');
  }
  return { timezone: s.timezone, latitude: s.latitude, longitude: s.longitude, bands, restartChromeAt: s.restartChromeAt };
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

// Minuto d'inizio di ogni fascia nel giorno date (AAAA-MM-GG).
export function bandStarts(schedule, date) {
  let sun = null;
  return schedule.bands.map((band) => {
    const clock = clockMinutes(band.from);
    if (clock !== null) return clock;
    const [, event, sign, offset] = SUN.exec(band.from);
    sun ??= SunCalc.getTimes(new Date(`${date}T12:00:00Z`), schedule.latitude, schedule.longitude);
    const instant = sun[event].getTime();
    if (!Number.isFinite(instant)) return null; // il sole non sorge o non tramonta
    const delta = (sign === '-' ? -1 : 1) * Number(offset ?? 0);
    return Math.min(24 * 60 - 1, Math.max(0, localParts(instant, schedule.timezone).minutes + delta));
  });
}

// Indice della fascia iniziata più tardi entro limit (a pari ora vince quella che viene dopo nel file).
function latest(starts, limit) {
  let best = null;
  starts.forEach((start, i) => {
    if (start === null || start > limit) return;
    if (best === null || start >= starts[best]) best = i;
  });
  return best;
}

// Fascia in vigore all'istante ms: l'ultima iniziata oggi, altrimenti l'ultima di ieri (dopo la mezzanotte).
export function stateAt(schedule, ms) {
  const { date, minutes } = localParts(ms, schedule.timezone);
  let i = latest(bandStarts(schedule, date), minutes);
  if (i === null) {
    const yesterday = new Date(Date.parse(`${date}T12:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
    i = latest(bandStarts(schedule, yesterday), 24 * 60);
  }
  if (i === null) return { band: null, from: null, brightness: 1, blackout: false };
  const b = schedule.bands[i];
  return { band: i, from: b.from, brightness: b.blackout ? null : b.brightness, blackout: b.blackout === true };
}
