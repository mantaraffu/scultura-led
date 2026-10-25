import { stateAt, upcoming, nextDifferent } from './scheduler/schedule.js';

const ORIGIN = { 'manual-off': 'spenta a mano', 'manual-brightness': 'luminosità a mano', program: 'orari' };
const iso = (ms) => (ms === null || ms === undefined ? null : new Date(ms).toISOString());
const describe = (e) => (e.blackout ? 'spenta' : `luminosità ${Math.round(e.brightness * 100)}%`);

// Stato dell'opera (spec del pannello §2.4): spenta a mano → luminosità a mano → programma del giorno.
// Applica all'avvio, a ogni comando e a ogni cambio (controllo ogni tickMs).
export function createOpera({ schedule, manual, apply, now = () => Date.now(), tickMs = 30000, log = { info() {}, warn() {} } }) {
  let sched = schedule;
  let key = null; // ultimo stato applicato
  let since = null;
  let timer = null;

  function effective(t) {
    const m = manual.get(t);
    const program = stateAt(sched, t);
    if (m.off) return { blackout: true, brightness: null, origin: 'manual-off', program };
    if (m.brightness) return { blackout: false, brightness: m.brightness.value, origin: 'manual-brightness', program };
    return { blackout: program.blackout, brightness: program.brightness, origin: 'program', program };
  }

  // force: si applica anche se lo stato è lo stesso (i comandi riallineano VX400 e renderer).
  async function check(force = false) {
    const t = now();
    manual.expire(t);
    const e = effective(t);
    const next = JSON.stringify([e.blackout, e.brightness]);
    if (!force && next === key) return { changed: false, applied: true };
    let result;
    try {
      result = await apply(e);
    } catch (err) {
      log.warn(`Opera: ${describe(e)} non applicata: ${err.message}`);
      return { changed: false, applied: false };
    }
    if (next !== key) {
      since = iso(t);
      log.info(`Opera: ${describe(e)} (${ORIGIN[e.origin]})`);
    }
    key = next;
    return { changed: true, applied: result?.applied !== false };
  }

  function status() {
    const t = now();
    const e = effective(t);
    const m = manual.get(t);
    let until = null;
    let after = null;
    if (e.origin === 'manual-brightness') {
      until = m.brightness.until === null ? null : Date.parse(m.brightness.until);
      after = until === null ? null : stateAt(sched, until);
    } else if (e.origin === 'program') {
      after = nextDifferent(sched, t);
      until = after?.at ?? null;
    }
    return {
      on: !e.blackout,
      brightness: e.brightness,
      origin: e.origin,
      program: e.program.program,
      from: e.program.from,
      until: iso(until),
      next: after ? { program: after.program, brightness: after.brightness, blackout: after.blackout } : null,
      manual: {
        off: m.off?.since ?? null,
        brightness: m.brightness ? { value: m.brightness.value, until: m.brightness.until } : null,
      },
      since,
    };
  }

  return {
    applyNow: () => check(),
    start() {
      timer ??= setInterval(() => {
        check().catch((err) => log.warn(`Opera: ${err.message}`));
      }, tickMs);
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
    async setOff(off) {
      manual.setOff(off, now());
      log.info(off ? 'Opera spenta a mano' : 'Opera riaccesa a mano');
      return check(true);
    },
    // Luminosità a mano fino al prossimo cambio previsto; null torna agli orari.
    async setBrightness(value) {
      const t = now();
      if (value === null) manual.clearBrightness();
      else manual.setBrightness(value, t, upcoming(sched, t)[0]?.at ?? null);
      return check(true);
    },
    // Nuovi orari: la luminosità a mano resta fino al prossimo cambio previsto dai nuovi orari.
    async setSchedule(next) {
      sched = next;
      const t = now();
      if (manual.get(t).brightness) manual.setUntil(upcoming(sched, t)[0]?.at ?? null);
      return check();
    },
    schedule: () => sched,
    status,
  };
}
