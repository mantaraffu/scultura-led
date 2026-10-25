import { appendFileSync, mkdirSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const FILE = /^(\d{4}-\d{2}-\d{2})\.log$/;
const DAY_MS = 24 * 60 * 60 * 1000;

// Data locale AAAA-MM-GG: un file di log per giorno.
export function localDay(ms) {
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function format(args) {
  return args
    .map((a) => {
      if (a instanceof Error) return a.message;
      if (typeof a === 'string') return a;
      try {
        return JSON.stringify(a);
      } catch {
        return String(a);
      }
    })
    .join(' ')
    .replace(/\r?\n/g, ' | ')
    .slice(0, 2000);
}

// Log su file a rotazione giornaliera e ultimi eventi in memoria (per il pannello).
// Non lancia mai: disco pieno o cartella sparita non devono fermare l'opera (resta memoria ed eco).
export function createLog({ dir, keepDays = 30, recent = 100, now = () => Date.now(), echo = null }) {
  try {
    mkdirSync(dir, { recursive: true });
  } catch { /* si riprova a scrivere a ogni evento */ }
  const events = [];
  let day = null;

  function prune(today) {
    const limit = Date.parse(`${today}T00:00:00Z`) - keepDays * DAY_MS;
    for (const name of readdirSync(dir)) {
      const m = FILE.exec(name);
      if (m && Date.parse(`${m[1]}T00:00:00Z`) < limit) unlinkSync(join(dir, name));
    }
  }

  function write(level, args) {
    const t = now();
    const at = new Date(t).toISOString();
    const message = format(args);
    events.push({ at, level, message });
    if (events.length > recent) events.shift();
    const today = localDay(t);
    try {
      if (today !== day) {
        day = today;
        prune(today);
      }
    } catch { /* la pulizia riproverà domani */ }
    try {
      appendFileSync(join(dir, `${today}.log`), `${at} ${level.toUpperCase()} ${message}\n`);
    } catch { /* evento comunque in memoria */ }
    try {
      echo?.[level]?.(message);
    } catch { /* ignorato */ }
  }

  return {
    info: (...args) => write('info', args),
    warn: (...args) => write('warn', args),
    error: (...args) => write('error', args),
    events: () => events.map((e) => ({ ...e })),
  };
}
