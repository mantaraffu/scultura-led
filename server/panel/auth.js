import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';
import { writeJsonAtomic } from '../files.js';

const scrypt = promisify(scryptCallback);
const N = 16384;
const R = 8;
const P = 1;
const KEY_BYTES = 32;
const HOUR = 3600 * 1000;
export const MIN_PASSWORD = 10;

export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
    throw new Error(`la password deve avere almeno ${MIN_PASSWORD} caratteri`);
  }
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize('NFC'), salt, KEY_BYTES, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [n, r, p] = parts.slice(1, 4).map(Number);
  const salt = Buffer.from(parts[4], 'base64');
  const expected = Buffer.from(parts[5], 'base64');
  if (![n, r, p].every(Number.isInteger) || salt.length === 0 || expected.length === 0) return false;
  // Parametri fuori misura: si rifiuta senza calcolare (evita costi o errori enormi).
  if (n < 1024 || n > 1048576 || (n & (n - 1)) !== 0 || r < 1 || r > 32 || p < 1 || p > 16) return false;
  try {
    const key = await scrypt(password.normalize('NFC'), salt, expected.length, { N: n, r, p, maxmem: 64 * 1024 * 1024 });
    return timingSafeEqual(key, expected);
  } catch {
    return false;
  }
}

export function readAdmin(file) {
  try {
    const admin = JSON.parse(readFileSync(file, 'utf8'));
    return typeof admin?.hash === 'string' ? admin : null;
  } catch {
    return null;
  }
}

export async function writeAdmin(file, password, now = Date.now()) {
  writeJsonAtomic(file, { hash: await hashPassword(password), updatedAt: new Date(now).toISOString() }, { mode: 0o600 });
}

const digest = (token) => createHash('sha256').update(token).digest('hex');

// Sessioni del pannello. Nel file solo l'impronta del codice: chi lo legge non può entrare.
export function createSessions({ file, now = () => Date.now(), ttlMs = 30 * 24 * HOUR, log = { warn() {} } }) {
  let sessions = {};
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    for (const [k, v] of Object.entries(raw ?? {})) if (/^[0-9a-f]{64}$/.test(k) && Number.isFinite(v)) sessions[k] = v;
  } catch (err) {
    if (err.code !== 'ENOENT') log.warn(`Sessioni illeggibili, si riparte senza: ${err.message}`);
  }

  function save() {
    const t = now();
    for (const [k, expires] of Object.entries(sessions)) if (expires <= t) delete sessions[k];
    try {
      writeJsonAtomic(file, sessions, { mode: 0o600 });
    } catch (err) {
      log.warn(`Sessioni non salvate: ${err.message}`);
    }
  }

  return {
    create() {
      const token = randomBytes(32).toString('base64url');
      sessions[digest(token)] = now() + ttlMs;
      save();
      return token;
    },
    // Chiave della sessione se valida (e la rinnova), altrimenti null.
    check(token) {
      if (typeof token !== 'string' || token.length < 20) return null;
      const key = digest(token);
      const expires = sessions[key];
      const t = now();
      if (!expires || expires <= t) return null;
      if (t + ttlMs - expires > HOUR) {
        sessions[key] = t + ttlMs;
        save();
      }
      return key;
    },
    // true se la sessione con questa chiave esiste e non è scaduta (senza rinnovarla).
    valid(key) {
      return typeof key === 'string' && Object.hasOwn(sessions, key) && sessions[key] > now();
    },
    destroy(token) {
      if (typeof token !== 'string') return;
      delete sessions[digest(token)];
      save();
    },
    destroyAllExcept(key) {
      sessions = key && Object.hasOwn(sessions, key) ? { [key]: sessions[key] } : {};
      save();
    },
  };
}

// Blocco degli accessi per tutti dopo max errori di fila.
export function createLimiter({ now = () => Date.now(), max = 5, lockMs = 5 * 60 * 1000 } = {}) {
  let failures = 0;
  let lockedUntil = 0;
  return {
    lockedUntil: () => (lockedUntil > now() ? lockedUntil : null),
    fail() {
      failures++;
      if (failures < max) return false;
      failures = 0;
      lockedUntil = now() + lockMs;
      return true;
    },
    success() {
      failures = 0;
    },
  };
}
