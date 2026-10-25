import { stateAt } from './schedule.js';

const describe = (s) => (s.blackout ? `blackout (da ${s.from})` : `luminosità ${Math.round(s.brightness * 100)}% (da ${s.from})`);

// Applica la fascia oraria in vigore: subito all'avvio e poi a ogni cambio di fascia (controllo ogni tickMs).
// Un comando manuale di luminosità o blackout resta valido fino al cambio di fascia successivo.
export function createDayScheduler({ schedule, apply, now = () => Date.now(), tickMs = 30000, log = { info() {}, warn() {} } }) {
  let applied = null; // ultimo stato applicato
  let key = null;
  let since = null;
  let timer = null;

  async function check() {
    const state = stateAt(schedule, now());
    const next = JSON.stringify(state);
    if (next === key) return false;
    try {
      await apply(state);
    } catch (err) {
      log.warn(`Orari: ${describe(state)} non applicata: ${err.message}`);
      return false;
    }
    key = next;
    applied = state;
    since = new Date(now()).toISOString();
    log.info(`Orari: ${describe(state)}`);
    return true;
  }

  return {
    applyNow: check,
    start() {
      timer ??= setInterval(() => {
        check().catch((err) => log.warn(`Orari: ${err.message}`));
      }, tickMs);
    },
    stop() {
      clearInterval(timer);
      timer = null;
    },
    status: () => ({ ...applied, since }),
  };
}
