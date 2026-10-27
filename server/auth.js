import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { scryptSync, randomBytes, createHash, timingSafeEqual } from 'node:crypto';

const SCRYPT = 'scrypt';

export function hashPassword(password) {
  const salt = randomBytes(16);
  const key = scryptSync(password, salt, 64);
  return `${SCRYPT}$${salt.toString('hex')}$${key.toString('hex')}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== SCRYPT) return false;
  try {
    const salt = Buffer.from(parts[1], 'hex');
    const key = Buffer.from(parts[2], 'hex');
    const calc = scryptSync(password, salt, key.length);
    return timingSafeEqual(calc, key);
  } catch {
    return false;
  }
}

function readAdmin(path) {
  try {
    if (!existsSync(path)) return null;
    const raw = JSON.parse(readFileSync(path, 'utf8'));
    if (typeof raw?.hash !== 'string') return null;
    return raw;
  } catch {
    return null;
  }
}

export function createAuth({ configDir, dataDir, now = () => Date.now() }) {
  const adminPath = join(configDir, 'admin.json');
  const sessionsPath = join(dataDir, 'sessions.json');
  mkdirSync(dataDir, { recursive: true });

  let attempts = [];
  let lockedUntil = 0;

  function sessions() {
    try {
      if (!existsSync(sessionsPath)) return [];
      const raw = JSON.parse(readFileSync(sessionsPath, 'utf8'));
      return Array.isArray(raw) ? raw : [];
    } catch {
      return [];
    }
  }
  function saveSessions(list) {
    writeFileSync(sessionsPath, JSON.stringify(list, null, 2));
  }

  function isLocked() {
    const t = now();
    if (lockedUntil && t < lockedUntil) return lockedUntil;
    if (lockedUntil && t >= lockedUntil) lockedUntil = 0;
    return 0;
  }

  function recordFailure() {
    const t = now();
    attempts = attempts.filter((x) => t - x < 5 * 60 * 1000);
    attempts.push(t);
    if (attempts.length >= 5) lockedUntil = t + 5 * 60 * 1000;
  }

  return {
    configured: () => !!readAdmin(adminPath),
    isLocked,
    login(password) {
      const lock = isLocked();
      if (lock) return { ok: false, lockedUntil: lock };
      const admin = readAdmin(adminPath);
      if (!admin || !verifyPassword(password, admin.hash)) {
        recordFailure();
        return { ok: false, lockedUntil: isLocked() };
      }
      attempts = [];
      const code = randomBytes(32).toString('hex');
      const hash = createHash('sha256').update(code).digest('hex');
      const list = sessions().filter((s) => s.expiresAt > now());
      list.push({ hash, createdAt: now(), expiresAt: now() + 30 * 24 * 60 * 60 * 1000 });
      saveSessions(list);
      return { ok: true, token: code };
    },
    verify(token) {
      if (typeof token !== 'string' || token.length < 10) return false;
      const hash = createHash('sha256').update(token).digest('hex');
      const list = sessions();
      const idx = list.findIndex((s) => s.hash === hash && s.expiresAt > now());
      if (idx < 0) return false;
      list[idx].expiresAt = now() + 30 * 24 * 60 * 60 * 1000;
      saveSessions(list);
      return true;
    },
    logout(token) {
      if (typeof token !== 'string') return;
      const hash = createHash('sha256').update(token).digest('hex');
      saveSessions(sessions().filter((s) => s.hash !== hash));
    },
    changePassword(current, next) {
      const admin = readAdmin(adminPath);
      if (!admin || !verifyPassword(current, admin.hash)) return { ok: false, error: 'password attuale errata' };
      if (typeof next !== 'string' || next.length < 10) return { ok: false, error: 'la nuova password deve avere almeno 10 caratteri' };
      writeFileSync(adminPath, JSON.stringify({ hash: hashPassword(next), updatedAt: new Date(now()).toISOString() }, null, 2));
      saveSessions([]);
      return { ok: true };
    },
    setPassword(next) {
      if (typeof next !== 'string' || next.length < 10) return { ok: false, error: 'la nuova password deve avere almeno 10 caratteri' };
      mkdirSync(dirname(adminPath), { recursive: true });
      writeFileSync(adminPath, JSON.stringify({ hash: hashPassword(next), updatedAt: new Date(now()).toISOString() }, null, 2));
      return { ok: true };
    },
  };
}
