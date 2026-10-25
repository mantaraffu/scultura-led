import { readFileSync } from 'node:fs';
import { writeJsonAtomic } from './files.js';

const iso = (ms) => new Date(ms).toISOString();

function sanitize(raw) {
  const off = raw?.off && typeof raw.off.since === 'string' ? { since: raw.off.since } : null;
  const b = raw?.brightness;
  const valid = b && Number.isFinite(b.value) && b.value >= 0 && b.value <= 1
    && typeof b.since === 'string' && (b.until === null || typeof b.until === 'string');
  return { off, brightness: valid ? { value: b.value, since: b.since, until: b.until } : null };
}

// Comandi dati a mano (spec del pannello §2.3), salvati in data/manual.json: sopravvivono ai riavvii.
export function createManualState({ file, now = () => Date.now(), log = { warn() {} } }) {
  let state = { off: null, brightness: null };
  try {
    state = sanitize(JSON.parse(readFileSync(file, 'utf8')));
  } catch (err) {
    if (err.code !== 'ENOENT') log.warn(`Stato manuale illeggibile, si riparte senza: ${err.message}`);
  }

  function save() {
    try {
      writeJsonAtomic(file, state);
    } catch (err) {
      log.warn(`Stato manuale non salvato: ${err.message}`);
    }
  }

  const alive = (t) => state.brightness !== null && (state.brightness.until === null || Date.parse(state.brightness.until) > t);

  return {
    get(t = now()) {
      return { off: state.off ? { ...state.off } : null, brightness: alive(t) ? { ...state.brightness } : null };
    },
    setOff(off, t = now()) {
      if (off === (state.off !== null)) return;
      state = { ...state, off: off ? { since: iso(t) } : null };
      save();
    },
    setBrightness(value, t, until) {
      state = { ...state, brightness: { value, since: iso(t), until: until === null ? null : iso(until) } };
      save();
    },
    // Nuova scadenza della luminosità a mano (es. orari cambiati): valore e since restano.
    setUntil(until) {
      if (state.brightness === null) return;
      state = { ...state, brightness: { ...state.brightness, until: until === null ? null : iso(until) } };
      save();
    },
    clearBrightness() {
      if (state.brightness === null) return;
      state = { ...state, brightness: null };
      save();
    },
    // Toglie la luminosità a mano scaduta; true se ha tolto qualcosa.
    expire(t = now()) {
      if (state.brightness === null || alive(t)) return false;
      state = { ...state, brightness: null };
      save();
      return true;
    },
  };
}
