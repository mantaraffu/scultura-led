// Testi del pannello: frasi semplici, ore nel fuso dell'opera.
export const pct = (v) => `${Math.round(v * 100)}%`;

const clocks = new Map();

export function clock(iso, timezone = 'Europe/Rome') {
  if (!iso) return '—';
  let f = clocks.get(timezone);
  if (!f) {
    f = new Intl.DateTimeFormat('it-IT', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    clocks.set(timezone, f);
  }
  return f.format(new Date(iso));
}

export const levelLabel = (change) => (change.blackout ? 'spenta' : pct(change.brightness));

const SUN = /^(sunrise|sunset)(?:([+-])(\d+))?$/;

// "07:00" → "dalle 07:00"; "sunset+30" → "dal tramonto + 30 min"; "sunrise-15" → "dall'alba − 15 min".
export function changeLabel(from) {
  const m = SUN.exec(from);
  if (!m) return `dalle ${from}`;
  const base = m[1] === 'sunrise' ? "dall'alba" : 'dal tramonto';
  return m[2] ? `${base} ${m[2] === '+' ? '+' : '−'} ${m[3]} min` : base;
}

// Lo stato dell'opera in una frase (spec del pannello §6.2).
export function operaSentence(opera, timezone) {
  if (!opera.on && opera.origin === 'manual-off') return `Spenta a mano dalle ${clock(opera.manual.off, timezone)}`;
  const parts = [opera.on ? 'Accesa' : 'Spenta'];
  if (opera.on) parts.push(pct(opera.brightness));
  if (opera.origin === 'manual-brightness') parts.push('a mano');
  if (opera.until) {
    const after = opera.next ? `, poi ${opera.next.blackout ? 'spenta' : pct(opera.next.brightness)}` : '';
    parts.push(`fino alle ${clock(opera.until, timezone)}${after}`);
  }
  return parts.join(' · ');
}

export function remaining(untilIso, nowIso) {
  const ms = Date.parse(untilIso) - Date.parse(nowIso);
  if (!Number.isFinite(ms) || ms <= 0) return 'sta per cambiare';
  const min = Math.round(ms / 60000);
  return min < 1 ? 'ancora meno di un minuto' : `ancora ${min} min`;
}

export function ago(iso, nowIso) {
  if (!iso) return 'mai';
  const s = Math.max(0, Math.round((Date.parse(nowIso) - Date.parse(iso)) / 1000));
  if (s < 60) return 'adesso';
  if (s < 3600) return `${Math.floor(s / 60)} min fa`;
  if (s < 86400) return `${Math.floor(s / 3600)} h fa`;
  return `${Math.floor(s / 86400)} giorni fa`;
}

const SILENT_MS = 30000; // oltre questo senza segnali, l'opera "non risponde"

// Avvisi in cima a ogni scheda (spec del pannello §6.3), dal più grave. Testi senza termini tecnici.
export function alerts(state, timezone) {
  const out = [];
  if (state.opera.origin === 'manual-off') {
    out.push({ kind: 'off', level: 'danger', text: `Opera spenta a mano dalle ${clock(state.opera.manual.off, timezone)}` });
  }
  if (state.playlist.status.trial) out.push({ kind: 'trial', level: 'warn', text: 'In prova: modifiche non salvate' });
  if (state.renderer?.testPattern) out.push({ kind: 'pattern', level: 'warn', text: "Sull'opera c'è un'immagine di prova" });
  const beat = state.renderer?.lastHeartbeat;
  if (!beat || Date.parse(state.generatedAt) - Date.parse(beat) > SILENT_MS) {
    out.push({ kind: 'renderer', level: 'warn', text: "L'opera non risponde: nessun segnale dalla pagina che la disegna" });
  }
  if (state.vx400.enabled && !state.vx400.connected) out.push({ kind: 'vx400', level: 'warn', text: 'Controller dei LED non collegato' });
  if (state.supervisor.enabled && state.supervisor.restartsRecent >= 2) {
    out.push({ kind: 'chrome', level: 'warn', text: "La pagina dell'opera si è riavviata più volte di recente" });
  }
  if (state.sources.some((s) => s.ok === false)) out.push({ kind: 'data', level: 'warn', text: 'Dati dei sensori non aggiornati' });
  return out;
}
