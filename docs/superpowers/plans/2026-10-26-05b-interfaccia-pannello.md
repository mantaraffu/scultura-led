# Piano 5b — Interfaccia del pannello: implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** La pagina web del pannello, da telefono e da PC: accesso con password, quattro schede (Opera, Scene, Orari, Stato), avvisi sempre visibili, stato in diretta, stile scuro tecnico.

**Architecture:** Pagine statiche in `panel/` servite dal server su `/panel/`, senza compilazione: Preact + htm dal pacchetto `htm` (file `preact/standalone`, servito da `node_modules` su `/vendor/htm/`). Il codice importa `#preact`: nel browser lo risolve l'import map di `index.html`, in Node il campo `imports` di `package.json`, così gli stessi file si provano in Node con jsdom. Logica pura separata dai componenti: `format.js` (testi), `schedule-edit.js` (modifiche agli orari), `api.js` (richieste), `live.js` (WebSocket). Ogni scheda è un componente `({ state, api, notify })`.

**Tech Stack:** Preact 10 + htm 3.1.1 (`htm/preact/standalone`), CSS semplice, `node:test` + jsdom 30.1.2 (solo per i test).

**Spec:** `docs/superpowers/specs/2026-10-25-pannello-design.md` (§1, §5, §6). API e forma dello stato: piano 5a (`docs/superpowers/plans/2026-10-25-05a-motore-pannello.md`, note di esecuzione).

## Global Constraints

- Node.js ≥ 24, moduli ES, `npm test`. Dipendenza nuova: `htm` 3.1.1 (versione esatta). Solo per i test: `jsdom` 30.1.2 (devDependency, versione esatta). Nessuna CDN, nessuna compilazione.
- Testi in italiano, semplici. **Niente termini tecnici nelle schede Opera, Scene e Orari** (VX400, Chrome, fps, heartbeat solo nella scheda Stato).
- Stile scuro tecnico: fondo `#0e0f12`, card `#1a1c21`, testo `#e8e8ea`, accento rosso `#d9483b` per spegnere, verde `#2fa36b` per riaccendere, giallo `#f5c542` per la luminosità.
- Telefono: schede in basso. Da 900 px di larghezza: menu laterale, scheda Opera su due colonne. Pulsanti alti almeno 44 px.
- Tutte le azioni con corpo JSON (anche `{}`) e `credentials: 'same-origin'`: le API del 5a lo richiedono (`Origin` lo aggiunge il browser).
- Le API del server non cambiano, salvo: `/` e `/panel` reindirizzano a `/panel/`; `/panel/` e `/vendor/htm/` serviti come file statici.
- `config/widata.json` non va mai letto; `npm start` non va lanciato; nei test niente browser vero; non creare `config/admin.json` reale.
- Commit in italiano come i precedenti, ultima riga dopo una riga vuota: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Decisioni di questo piano (rispetto alla spec)

- **Riordino della playlist con frecce ↑ ↓** invece del trascinamento: il trascinamento non funziona in modo affidabile al tocco senza una libreria; le frecce sì. Il trascinamento si può aggiungere dopo.
- **Conferma dello spegnimento dentro la pagina** (riquadro "Sicuro? No / Sì"), non con la finestra del browser.
- **Modifiche a playlist e orari come bozza**: si modificano liberamente, una barra "Salva / Annulla" compare quando c'è qualcosa da salvare. La prova dal vivo dei parametri è a parte (manda subito i valori all'opera, "Salva nella playlist" li tiene).
- **Calendario**: tocco su un giorno → scelta del programma e "solo questo giorno" / "tutti i <giorno>". Il nome del giorno nel menu è quello della data toccata.
- **Luminosità dei cambi** scelta da un elenco: "spenta", 5%, 10% … 100% (più il valore attuale se diverso).
- **Uscita dalla sessione**: un errore 401 da qualsiasi richiesta o la chiusura 1008 del WebSocket riportano alla pagina di accesso.

## File di questo piano

| File | Responsabilità |
|---|---|
| `panel/index.html`, `panel/style.css`, `panel/main.js` | Pagina, stile, avvio |
| `panel/format.js` | Testi: percentuali, ore, frase dello stato, "fino a quando", avvisi |
| `panel/schedule-edit.js` | Funzioni pure per calendario e programmi |
| `panel/api.js` | Richieste alle API del pannello, errori, 401 |
| `panel/live.js` | WebSocket `/ws?role=panel` con riconnessione |
| `panel/ui.js` | Componenti comuni: bozza, barra Salva, conferma, interruttore, controlli dei parametri, card |
| `panel/tabs/opera.js`, `scene.js`, `orari.js`, `stato.js` | Le quattro schede |
| `panel/app.js` | Accesso, schede, avvisi, messaggi, stato in diretta |
| `server/app.js` | `/panel/`, `/vendor/htm/`, reindirizzamenti |
| `test/panel-ui/dom.js`, `test/panel-ui/fixtures.js` | DOM finto (jsdom), stato e API finti per i test |

---

### Task 1: Fondamenta e testi del pannello

**Files:**
- Modify: `package.json`
- Create: `panel/format.js`, `test/panel-ui/dom.js`, `test/panel-ui/fixtures.js`
- Test: `test/panel-ui/format.test.js`

**Interfaces:**
- Produces:
  - `package.json`: dipendenza `"htm": "3.1.1"`, devDependency `"jsdom": "30.1.2"`, `"imports": { "#preact": "htm/preact/standalone" }`.
  - `panel/format.js`: `pct(v)` → `"40%"`; `clock(iso, timezone = 'Europe/Rome')` → `"17:31"` (o `"—"` se manca); `levelLabel(change)` → `"spenta"` o `"40%"`; `changeLabel(from)` → `"dalle 07:00"`, `"dal tramonto"`, `"dal tramonto + 30 min"`, `"dall'alba − 15 min"`; `operaSentence(opera, timezone)`; `remaining(untilIso, nowIso)`; `ago(iso, nowIso)`; `alerts(state, timezone)` → `[{ kind: 'off'|'trial'|'renderer'|'vx400'|'chrome'|'data', level: 'danger'|'warn', text }]`.
  - `test/panel-ui/dom.js`: crea il DOM jsdom al caricamento; esporta `html`, `mount(vnode)` → elemento radice, `settle()`, `click(el)`, `setValue(el, value, type = 'change')`, `setChecked(el, checked)`, `submit(form)`, `button(root, text)` (testo esatto), `buttonLike(root, text)` (contiene), `text(root)`.
  - `test/panel-ui/fixtures.js`: `makeState(override)` (stato completo come `/api/panel/state`, il 26/10/2026 alle 11:00 ora di Roma), `fakeApi(overrides)` (tutte le funzioni di `api.js`, registra le chiamate in `api.calls`).

- [ ] **Step 1: Dipendenze**

In `package.json` aggiungi in `"dependencies"` la riga `"htm": "3.1.1",` (in ordine alfabetico, dopo `better-sqlite3`), e dopo `"dependencies"` aggiungi:

```json
  "devDependencies": {
    "jsdom": "30.1.2"
  },
  "imports": {
    "#preact": "htm/preact/standalone"
  }
```

Run: `npm install` (aggiorna `package-lock.json`).
Controllo: `node --input-type=module -e "import { html } from '#preact'; console.log(typeof html)"` stampa `function`.

- [ ] **Step 2: Aiuti per i test** — `test/panel-ui/dom.js`:

```js
// DOM finto per provare il pannello in Node: va importato per primo nei test del pannello.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8080/panel/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;

const { html, render } = await import('#preact');
export { html };

let root = null;

export function mount(vnode) {
  if (root) render(null, root);
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app');
  render(vnode, root);
  return root;
}

// Lascia finire gli aggiornamenti di Preact e le promesse in sospeso.
export async function settle() {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
}

const need = (el) => {
  if (!el) throw new Error('elemento non trovato');
  return el;
};

export function click(el) {
  need(el).dispatchEvent(new window.Event('click', { bubbles: true }));
}

export function setValue(el, value, type = 'change') {
  need(el).value = String(value);
  el.dispatchEvent(new window.Event(type, { bubbles: true }));
}

export function setChecked(el, checked) {
  need(el).checked = checked;
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

export function submit(form) {
  need(form).dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

export const button = (r, label) => [...r.querySelectorAll('button')].find((b) => b.textContent.trim() === label) ?? null;
export const buttonLike = (r, label) => [...r.querySelectorAll('button')].find((b) => b.textContent.includes(label)) ?? null;
export const text = (r) => r.textContent.replace(/\s+/g, ' ');
```

`test/panel-ui/fixtures.js`:

```js
// Stato come lo manda il server (GET /api/panel/state) e API finta per i test del pannello.
function merge(a, b) {
  if (b === undefined) return a;
  const plain = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!plain(a) || !plain(b)) return b;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = merge(a[k], v);
  return out;
}

// Lunedì 26/10/2026, 11:00 ora di Roma (10:00 UTC).
export function makeState(override = {}) {
  const base = {
    generatedAt: '2026-10-26T10:00:00.000Z',
    opera: {
      on: true, brightness: 1, origin: 'program', program: 'Normale', from: '07:00',
      until: '2026-10-26T16:31:00.000Z', next: { program: 'Normale', brightness: 0.4, blackout: false },
      manual: { off: null, brightness: null }, since: '2026-10-26T06:00:00.000Z',
    },
    today: {
      date: '2026-10-26', program: 'Normale',
      changes: [
        { from: '07:00', brightness: 1, at: '2026-10-26T06:00:00.000Z' },
        { from: 'sunset', brightness: 0.4, at: '2026-10-26T16:31:00.000Z' },
        { from: '23:00', brightness: 0.25, at: '2026-10-26T22:00:00.000Z' },
      ],
      sunrise: '2026-10-26T05:50:00.000Z', sunset: '2026-10-26T16:31:00.000Z',
    },
    schedule: {
      config: {
        timezone: 'Europe/Rome', latitude: 40.7259, longitude: 8.5557,
        programs: {
          Normale: [{ from: '07:00', brightness: 1 }, { from: 'sunset', brightness: 0.4 }, { from: '23:00', brightness: 0.25 }],
          Evento: [{ from: '07:00', brightness: 1 }],
        },
        default: 'Normale', weekdays: {}, dates: {}, restartChromeAt: '04:00',
      },
      error: null,
    },
    playlist: {
      config: {
        defaultMinutes: 5,
        items: [
          { scene: 'barre.js', minutes: 5, params: { pulse: 0.3 }, enabled: true },
          { scene: 'orbita.js', minutes: 3, params: {}, enabled: true },
        ],
      },
      status: {
        scene: 'barre.js', params: { pulse: 0.3 }, index: 0, startedAt: '2026-10-26T09:58:00.000Z',
        endsAt: '2026-10-26T10:03:00.000Z', available: 2, shown: false, trial: null,
      },
      error: null,
    },
    scenes: [
      {
        file: 'barre.js', name: 'Barre dei sensori', author: 'scultura-led', space: 'strip', error: null,
        params: { pulse: { type: 'number', label: 'Pulsazione', min: 0, max: 1, step: 0.1, unit: null, default: 0.3 } },
      },
      {
        file: 'orbita.js', name: 'Orbita', author: 'scultura-led', space: 'panorama', error: null,
        params: { speed: { type: 'number', label: 'Velocità', min: 0.1, max: 3, step: null, unit: '×', default: 1 } },
      },
    ],
    renderer: {
      lastHeartbeat: '2026-10-26T09:59:59.000Z', fps: 60, scene: 'barre.js', testPattern: null,
      blackout: false, brightness: 1, errors: [], frameErrors: { count: 0, message: null },
    },
    thumbnailAt: '2026-10-26T09:59:58.000Z',
    vx400: {
      enabled: true, host: '192.168.1.50', port: 5200, connected: true, model: '0a0b',
      lastAck: '2026-10-26T09:59:50.000Z', lastError: null, failures: 0, inputStatus: null,
      desired: { brightness: 1, mode: 'normal' },
    },
    soft: { softBrightness: 1, softBlackout: false },
    supervisor: {
      enabled: true, running: true, pid: 123, startedAt: '2026-10-26T04:00:00.000Z',
      lastHealthy: '2026-10-26T09:59:59.000Z', restartsRecent: 0, lastReboot: null, lastAction: null,
    },
    sources: [{ name: 'widata', ok: true, failures: 0, lastSuccess: '2026-10-26T09:55:00.000Z', lastError: null }],
    events: [
      { at: '2026-10-26T06:00:00.000Z', level: 'info', message: 'Opera: luminosità 100% (orari)' },
      { at: '2026-10-26T08:00:00.000Z', level: 'warn', message: 'VX400: risposta in ritardo' },
      { at: '2026-10-26T09:00:00.000Z', level: 'error', message: 'Chrome non avviato' },
    ],
    patterns: { app: ['columns', 'panels', 'gradient', 'white'], vx400: true },
  };
  return merge(base, override);
}

const NAMES = [
  'auth', 'login', 'logout', 'changePassword', 'state', 'operaOff', 'operaOn', 'brightness', 'sceneNext',
  'sceneShow', 'trial', 'trialEnd', 'testPattern', 'savePlaylist', 'saveSchedule',
];

export function fakeApi(overrides = {}) {
  const api = { calls: [] };
  for (const name of NAMES) {
    api[name] = async (...args) => {
      api.calls.push([name, ...args]);
      return overrides[name] ? overrides[name](...args) : { ok: true };
    };
  }
  return api;
}
```

- [ ] **Step 3: Scrivi i test che falliscono** — `test/panel-ui/format.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pct, clock, levelLabel, changeLabel, operaSentence, remaining, ago, alerts } from '../../panel/format.js';
import { makeState } from './fixtures.js';

const TZ = 'Europe/Rome';

test('percentuali, ore di Roma, livelli e cambi in parole', () => {
  assert.equal(pct(0.4), '40%');
  assert.equal(pct(1), '100%');
  assert.equal(clock('2026-10-26T16:31:00.000Z', TZ), '17:31');
  assert.equal(clock('2026-07-01T16:31:00.000Z', TZ), '18:31');
  assert.equal(clock(null, TZ), '—');
  assert.equal(levelLabel({ from: '01:00', blackout: true }), 'spenta');
  assert.equal(levelLabel({ from: '07:00', brightness: 0.25 }), '25%');
  assert.equal(changeLabel('07:00'), 'dalle 07:00');
  assert.equal(changeLabel('sunset'), 'dal tramonto');
  assert.equal(changeLabel('sunset+30'), 'dal tramonto + 30 min');
  assert.equal(changeLabel('sunrise-15'), "dall'alba − 15 min");
});

test('frase dello stato: orari, luminosità a mano, spenta a mano, spenta dagli orari', () => {
  const s = makeState();
  assert.equal(operaSentence(s.opera, TZ), 'Accesa · 100% · fino alle 17:31, poi 40%');
  const manual = makeState({ opera: { origin: 'manual-brightness', brightness: 0.6, manual: { brightness: { value: 0.6, until: '2026-10-26T16:31:00.000Z' } } } }).opera;
  assert.equal(operaSentence(manual, TZ), 'Accesa · 60% · a mano · fino alle 17:31, poi 40%');
  const off = makeState({ opera: { on: false, brightness: null, origin: 'manual-off', until: null, next: null, manual: { off: '2026-10-26T17:03:00.000Z' } } }).opera;
  assert.equal(operaSentence(off, TZ), 'Spenta a mano dalle 18:03');
  const night = makeState({ opera: { on: false, brightness: null, until: '2026-10-27T06:00:00.000Z', next: { program: 'Normale', brightness: 1, blackout: false } } }).opera;
  assert.equal(operaSentence(night, TZ), 'Spenta · fino alle 07:00, poi 100%');
  const always = makeState({ opera: { until: null, next: null } }).opera;
  assert.equal(operaSentence(always, TZ), 'Accesa · 100%');
});

test('tempo rimasto e "da quanto"', () => {
  const now = '2026-10-26T10:00:00.000Z';
  assert.equal(remaining('2026-10-26T10:03:00.000Z', now), 'ancora 3 min');
  assert.equal(remaining('2026-10-26T10:00:20.000Z', now), 'ancora meno di un minuto');
  assert.equal(remaining('2026-10-26T09:59:00.000Z', now), 'sta per cambiare');
  assert.equal(ago('2026-10-26T09:59:30.000Z', now), 'adesso');
  assert.equal(ago('2026-10-26T09:55:00.000Z', now), '5 min fa');
  assert.equal(ago('2026-10-26T07:00:00.000Z', now), '3 h fa');
  assert.equal(ago('2026-10-23T10:00:00.000Z', now), '3 giorni fa');
  assert.equal(ago(null, now), 'mai');
});

test('avvisi: nessuno quando va tutto bene; poi dal più grave, senza termini tecnici', () => {
  assert.deepEqual(alerts(makeState(), TZ), []);
  const bad = makeState({
    opera: { on: false, brightness: null, origin: 'manual-off', manual: { off: '2026-10-26T17:03:00.000Z' } },
    playlist: { status: { trial: { scene: 'orbita.js', params: {}, endsAt: '2026-10-26T10:05:00.000Z' } } },
    renderer: { lastHeartbeat: '2026-10-26T09:58:00.000Z' },
    vx400: { connected: false },
    supervisor: { restartsRecent: 2 },
    sources: [{ name: 'widata', ok: false, failures: 3, lastSuccess: null, lastError: 'timeout' }],
  });
  const list = alerts(bad, TZ);
  assert.deepEqual(list.map((a) => a.kind), ['off', 'trial', 'renderer', 'vx400', 'chrome', 'data']);
  assert.equal(list[0].level, 'danger');
  assert.equal(list[0].text, 'Opera spenta a mano dalle 18:03');
  for (const a of list) assert.doesNotMatch(a.text, /VX400|Chrome|heartbeat|fps/);
  assert.deepEqual(alerts(makeState({ vx400: { enabled: false, connected: false }, supervisor: { enabled: false } }), TZ), []);
  assert.equal(alerts(makeState({ renderer: null }), TZ)[0].kind, 'renderer');
});
```

- [ ] **Step 4: Esegui il test e verifica che fallisca**

Run: `node --test test/panel-ui/format.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND` (`panel/format.js`).

- [ ] **Step 5: Implementa `panel/format.js`**

```js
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
```

- [ ] **Step 6: Esegui i test**

Run: `node --test test/panel-ui/format.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json panel/format.js test/panel-ui/dom.js test/panel-ui/fixtures.js test/panel-ui/format.test.js
git commit -m "Pannello: Preact e htm senza compilazione, testi dello stato e avvisi, DOM finto per i test

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Modifiche agli orari (funzioni pure)

**Files:**
- Create: `panel/schedule-edit.js`
- Test: `test/panel-ui/schedule-edit.test.js`

**Interfaces:**
- Produces: `WEEKDAYS`, `WEEKDAY_NAMES` (`mon` → `"lunedì"`…), `WEEKDAY_EVERY` (`mon` → `"tutti i lunedì"`, `sun` → `"tutte le domeniche"`), `weekdayOf(date)`, `programOf(schedule, date)`, `monthGrid('AAAA-MM')` → settimane (lunedì prima) di date o `null`, `shiftMonth(month, delta)`, `assignDay(schedule, date, program, 'day'|'weekday')`, `usage(schedule, name)` → `{ isDefault, weekdays, dates }`, `addProgram(schedule, name, copyOf)`, `renameProgram(schedule, from, to)`, `deleteProgram(schedule, name)`, `setDefault(schedule, name)`, `setChanges(schedule, name, changes)`, `parseFrom(from)` → `{ kind: 'clock'|'sunrise'|'sunset', time, offset }`, `formatFrom(parsed)`, `localMinutes(iso, timezone)`, `changeMinutes(from, { sunrise, sunset })`, `barSegments(points)` → `[{ start, end, level }]`, `PROGRAM_COLORS`, `programColors(schedule)`. Tutte restituiscono una copia, non modificano l'argomento; gli errori sono `Error` con messaggi in italiano.

- [ ] **Step 1: Scrivi i test che falliscono** — `test/panel-ui/schedule-edit.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  weekdayOf, programOf, monthGrid, shiftMonth, assignDay, usage, addProgram, renameProgram, deleteProgram,
  setDefault, setChanges, parseFrom, formatFrom, localMinutes, changeMinutes, barSegments, programColors, WEEKDAY_EVERY,
} from '../../panel/schedule-edit.js';
import { makeState } from './fixtures.js';

const base = () => makeState().schedule.config;

test('giorno della settimana e programma del giorno: data, poi giorno della settimana, poi predefinito', () => {
  assert.equal(weekdayOf('2026-10-26'), 'mon');
  assert.equal(weekdayOf('2026-11-01'), 'sun');
  const s = { ...base(), weekdays: { sun: 'Evento' }, dates: { '2026-10-28': 'Evento' } };
  assert.equal(programOf(s, '2026-10-27'), 'Normale');
  assert.equal(programOf(s, '2026-10-28'), 'Evento');
  assert.equal(programOf(s, '2026-11-01'), 'Evento');
  assert.equal(WEEKDAY_EVERY.sun, 'tutte le domeniche');
  assert.equal(WEEKDAY_EVERY.mon, 'tutti i lunedì');
});

test('calendario del mese: settimane da lunedì, celle vuote fuori dal mese; mese prima e dopo', () => {
  const weeks = monthGrid('2026-11'); // 1/11/2026 è domenica
  assert.equal(weeks[0].length, 7);
  assert.deepEqual(weeks[0].slice(0, 6), [null, null, null, null, null, null]);
  assert.equal(weeks[0][6], '2026-11-01');
  assert.equal(weeks.at(-1).filter(Boolean).at(-1), '2026-11-30');
  assert.equal(weeks.flat().filter(Boolean).length, 30);
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
});

test('assegnare un giorno: solo quel giorno o tutti i giorni della settimana; il predefinito non lascia voci inutili', () => {
  let s = assignDay(base(), '2026-10-31', 'Evento', 'day');
  assert.deepEqual(s.dates, { '2026-10-31': 'Evento' });
  s = assignDay(s, '2026-10-31', 'Normale', 'day');
  assert.deepEqual(s.dates, {});
  s = assignDay(base(), '2026-11-01', 'Evento', 'weekday');
  assert.deepEqual(s.weekdays, { sun: 'Evento' });
  // con le domeniche su Evento, una domenica normale ha bisogno di una data esplicita
  s = assignDay(s, '2026-11-08', 'Normale', 'day');
  assert.deepEqual(s.dates, { '2026-11-08': 'Normale' });
  s = assignDay(s, '2026-11-08', 'Normale', 'weekday');
  assert.deepEqual([s.weekdays, s.dates], [{}, {}]);
  assert.deepEqual(base().dates, {}); // l'originale non cambia
});

test('programmi: aggiungere, rinominare (anche nel calendario), predefinito, eliminare solo se non usato', () => {
  let s = addProgram(base(), '  Festa ', 'Normale');
  assert.deepEqual(s.programs.Festa, base().programs.Normale);
  assert.throws(() => addProgram(s, 'Festa'), /esiste già/);
  assert.throws(() => addProgram(s, ''), /da 1 a 40/);
  s = assignDay(s, '2026-12-31', 'Festa', 'day');
  s = { ...s, weekdays: { sat: 'Festa' } };
  s = renameProgram(s, 'Festa', 'Capodanno');
  assert.ok(s.programs.Capodanno && !s.programs.Festa);
  assert.deepEqual([s.dates['2026-12-31'], s.weekdays.sat], ['Capodanno', 'Capodanno']);
  assert.deepEqual(usage(s, 'Capodanno'), { isDefault: false, weekdays: ['sat'], dates: ['2026-12-31'] });
  assert.throws(() => deleteProgram(s, 'Capodanno'), /usato nel calendario/);
  assert.throws(() => deleteProgram(s, 'Normale'), /predefinito/);
  assert.deepEqual(Object.keys(deleteProgram(s, 'Evento').programs), ['Normale', 'Capodanno']);
  s = setDefault(s, 'Evento');
  assert.equal(s.default, 'Evento');
  s = setChanges(s, 'Evento', [{ from: '08:00', brightness: 0.5 }]);
  assert.deepEqual(s.programs.Evento, [{ from: '08:00', brightness: 0.5 }]);
  assert.throws(() => renameProgram(s, 'Evento', 'Normale'), /esiste già/);
});

test('"from" scomposto e ricomposto; minuti del giorno con alba e tramonto', () => {
  assert.deepEqual(parseFrom('07:30'), { kind: 'clock', time: '07:30', offset: 0 });
  assert.deepEqual(parseFrom('sunset+30'), { kind: 'sunset', time: null, offset: 30 });
  assert.deepEqual(parseFrom('sunrise-15'), { kind: 'sunrise', time: null, offset: -15 });
  assert.equal(formatFrom({ kind: 'clock', time: '07:30', offset: 0 }), '07:30');
  assert.equal(formatFrom({ kind: 'sunset', time: null, offset: 0 }), 'sunset');
  assert.equal(formatFrom({ kind: 'sunrise', time: null, offset: -15 }), 'sunrise-15');
  assert.equal(localMinutes('2026-10-26T16:31:00.000Z', 'Europe/Rome'), 17 * 60 + 31);
  const sun = { sunrise: 6 * 60 + 50, sunset: 17 * 60 + 31 };
  assert.equal(changeMinutes('07:00', sun), 420);
  assert.equal(changeMinutes('sunset+30', sun), 17 * 60 + 61);
  assert.equal(changeMinutes('sunrise', { sunrise: null, sunset: null }), null);
});

test('barra delle 24 ore: prima del primo cambio vale l\'ultimo del giorno', () => {
  assert.deepEqual(barSegments([{ minutes: 420, level: 1 }, { minutes: 1380, level: 0.25 }]), [
    { start: 0, end: 420, level: 0.25 },
    { start: 420, end: 1380, level: 1 },
    { start: 1380, end: 1440, level: 0.25 },
  ]);
  assert.deepEqual(barSegments([{ minutes: 0, level: null }]), [{ start: 0, end: 1440, level: null }]);
  assert.deepEqual(barSegments([]), [{ start: 0, end: 1440, level: 1 }]);
  assert.deepEqual(barSegments([{ minutes: null, level: 1 }, { minutes: 600, level: 0.5 }]), [
    { start: 0, end: 600, level: 0.5 }, { start: 600, end: 1440, level: 0.5 },
  ]);
  const colors = programColors(base());
  assert.match(colors.Normale, /^#[0-9a-f]{6}$/);
  assert.notEqual(colors.Normale, colors.Evento);
});
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Run: `node --test test/panel-ui/schedule-edit.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implementa `panel/schedule-edit.js`**

```js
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
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/panel-ui/schedule-edit.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add panel/schedule-edit.js test/panel-ui/schedule-edit.test.js
git commit -m "Pannello: calendario e programmi come funzioni pure (assegna giorni, rinomina, elimina, barra delle 24 ore)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: Richieste al server e stato in diretta

**Files:**
- Create: `panel/api.js`, `panel/live.js`
- Test: `test/panel-ui/api.test.js`, `test/panel-ui/live.test.js`

**Interfaces:**
- Produces:
  - `ApiError(status, message)`; `createApi({ fetchImpl })` → `{ auth(), login(password), logout(), changePassword(current, next), state(), operaOff(), operaOn(), brightness(value | null), sceneNext(), sceneShow(scene), trial(scene, params), trialEnd(), testPattern(source, pattern), savePlaylist(config), saveSchedule(schedule) }`, ognuna → `Promise` del JSON di risposta; errori come `ApiError` (status 0 se il server non risponde, messaggio del server se c'è). `guarded(api, onUnauthorized)` → stesso oggetto, chiama `onUnauthorized()` su ogni `ApiError` 401 e rilancia.
  - `connectLive({ url, onState, onStatus, WebSocketImpl, setTimer, clearTimer })` → `{ close() }`. `onStatus('online' | 'offline' | 'denied')`; `'denied'` per la chiusura 1008 (niente riconnessione); altrimenti riconnessione dopo 1 s, 2 s, 4 s… fino a 15 s. `liveUrl(location)` → `ws(s)://host/ws?role=panel`.

- [ ] **Step 1: Scrivi i test che falliscono**

`test/panel-ui/api.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, guarded, ApiError } from '../../panel/api.js';

function fakeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init]);
    const { status = 200, body = { ok: true }, raw } = handler(url, init) ?? {};
    return { ok: status >= 200 && status < 300, status, json: async () => (raw !== undefined ? JSON.parse(raw) : body) };
  };
  return { calls, fetchImpl };
}

test('azioni: POST con corpo JSON (anche vuoto) e credenziali della stessa origine', async () => {
  const f = fakeFetch(() => ({}));
  const api = createApi({ fetchImpl: f.fetchImpl });
  await api.operaOff();
  assert.deepEqual(f.calls[0], ['/api/panel/opera/off', {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}',
  }]);
  await api.brightness(null);
  assert.equal(f.calls[1][1].body, '{"value":null}');
  await api.trial('a.js', { s: 1 });
  assert.deepEqual([f.calls[2][0], f.calls[2][1].body], ['/api/panel/trial', '{"scene":"a.js","params":{"s":1}}']);
  await api.testPattern('vx400', 3);
  assert.equal(f.calls[3][1].body, '{"source":"vx400","pattern":3}');
  await api.savePlaylist({ items: [] });
  assert.deepEqual([f.calls[4][0], f.calls[4][1].method], ['/api/panel/playlist', 'PUT']);
  await api.saveSchedule({ programs: {} });
  assert.deepEqual([f.calls[5][0], f.calls[5][1].method], ['/api/panel/schedule', 'PUT']);
  await api.state();
  assert.deepEqual(f.calls[6], ['/api/panel/state', { method: 'GET', credentials: 'same-origin', headers: {} }]);
  await api.changePassword('vecchia-password', 'nuova-password');
  assert.equal(f.calls[7][1].body, '{"current":"vecchia-password","next":"nuova-password"}');
});

test('errori: messaggio del server, codice; server irraggiungibile; risposta non JSON', async () => {
  const api = createApi({ fetchImpl: fakeFetch(() => ({ status: 400, body: { error: 'scena non trovata: x.js' } })).fetchImpl });
  await assert.rejects(api.sceneShow('x.js'), (err) => err instanceof ApiError && err.status === 400 && err.message === 'scena non trovata: x.js');
  const down = createApi({ fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.state(), (err) => err.status === 0 && /non raggiungibile/.test(err.message));
  const html = createApi({ fetchImpl: fakeFetch(() => ({ status: 502, raw: '<html>' })).fetchImpl });
  await assert.rejects(html.state(), (err) => err.status === 502 && err.message === 'errore 502 dal server');
});

test('guarded: 401 avvisa e rilancia; gli altri errori no', async () => {
  let out = 0;
  const api = guarded(createApi({ fetchImpl: fakeFetch((url) => (url.endsWith('state') ? { status: 401, body: { error: 'accesso richiesto' } } : { status: 500, body: { error: 'errore interno' } })).fetchImpl }), () => out++);
  await assert.rejects(api.state(), (err) => err.status === 401);
  await assert.rejects(api.operaOn(), (err) => err.status === 500);
  assert.equal(out, 1);
});
```

`test/panel-ui/live.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { connectLive, liveUrl } from '../../panel/live.js';

function setup() {
  const sockets = [];
  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      sockets.push(this);
    }

    close() {
      this.closed = true;
    }
  }
  const timers = [];
  const states = [];
  const statuses = [];
  const live = connectLive({
    url: 'ws://h/ws?role=panel',
    onState: (s) => states.push(s),
    onStatus: (s) => statuses.push(s),
    WebSocketImpl: FakeWebSocket,
    setTimer: (fn, ms) => { const t = { fn, ms }; timers.push(t); return t; },
    clearTimer: (t) => { const i = timers.indexOf(t); if (i >= 0) timers.splice(i, 1); },
  });
  return { live, sockets, timers, states, statuses };
}

test('stato dai messaggi "state"; altri messaggi e testo rotto ignorati', () => {
  const s = setup();
  s.sockets[0].onopen();
  s.sockets[0].onmessage({ data: JSON.stringify({ type: 'state', state: { a: 1 } }) });
  s.sockets[0].onmessage({ data: JSON.stringify({ type: 'snapshot' }) });
  s.sockets[0].onmessage({ data: '{rotto' });
  assert.deepEqual(s.states, [{ a: 1 }]);
  assert.deepEqual(s.statuses, ['online']);
});

test('chiusura: riconnessione con attesa crescente fino a 15 s, poi di nuovo 1 s dopo una connessione riuscita', () => {
  const s = setup();
  const waits = [];
  for (let i = 0; i < 6; i++) {
    s.sockets.at(-1).onclose({ code: 1006 });
    waits.push(s.timers[0].ms);
    s.timers.shift().fn();
  }
  assert.deepEqual(waits, [1000, 2000, 4000, 8000, 15000, 15000]);
  assert.equal(s.statuses.at(-1), 'offline');
  s.sockets.at(-1).onopen();
  s.sockets.at(-1).onclose({ code: 1006 });
  assert.equal(s.timers[0].ms, 1000);
});

test('1008: accesso negato, niente riconnessione; close ferma tutto', () => {
  const s = setup();
  s.sockets[0].onclose({ code: 1008 });
  assert.deepEqual(s.statuses, ['denied']);
  assert.equal(s.timers.length, 0);
  const t = setup();
  t.live.close();
  assert.equal(t.sockets[0].closed, true);
  t.sockets[0].onclose({ code: 1000 });
  assert.equal(t.timers.length, 0);
});

test('liveUrl: ws in http, wss in https', () => {
  assert.equal(liveUrl({ protocol: 'http:', host: '10.0.0.5:8080' }), 'ws://10.0.0.5:8080/ws?role=panel');
  assert.equal(liveUrl({ protocol: 'https:', host: 'scultura.example.it' }), 'wss://scultura.example.it/ws?role=panel');
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/panel-ui/api.test.js test/panel-ui/live.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implementa**

`panel/api.js`:

```js
// Richieste alle API del pannello (spec del pannello §5). Ogni azione manda un corpo JSON, anche vuoto.
export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createApi({ fetchImpl = (...args) => globalThis.fetch(...args) } = {}) {
  async function request(method, path, body) {
    const init = { method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetchImpl(path, init);
    } catch {
      throw new ApiError(0, 'server non raggiungibile: controlla la connessione');
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      data = null;
    }
    if (!res.ok) throw new ApiError(res.status, data?.error ?? `errore ${res.status} dal server`);
    return data;
  }
  const post = (path, body = {}) => request('POST', `/api/panel/${path}`, body);
  return {
    auth: () => request('GET', '/api/panel/auth'),
    login: (password) => post('login', { password }),
    logout: () => post('logout'),
    changePassword: (current, next) => post('password', { current, next }),
    state: () => request('GET', '/api/panel/state'),
    operaOff: () => post('opera/off'),
    operaOn: () => post('opera/on'),
    brightness: (value) => post('brightness', { value }),
    sceneNext: () => post('scene/next'),
    sceneShow: (scene) => post('scene/show', { scene }),
    trial: (scene, params) => post('trial', { scene, params }),
    trialEnd: () => post('trial/end'),
    testPattern: (source, pattern) => post('test-pattern', { source, pattern }),
    savePlaylist: (config) => request('PUT', '/api/panel/playlist', config),
    saveSchedule: (schedule) => request('PUT', '/api/panel/schedule', schedule),
  };
}

// Stesse funzioni; una risposta 401 (sessione chiusa o scaduta) chiama onUnauthorized.
export function guarded(api, onUnauthorized) {
  const out = {};
  for (const [name, value] of Object.entries(api)) {
    out[name] = typeof value !== 'function' ? value : (...args) => value(...args).catch((err) => {
      if (err?.status === 401) onUnauthorized();
      throw err;
    });
  }
  return out;
}
```

`panel/live.js`:

```js
// Stato in diretta dal server (WebSocket /ws?role=panel), con riconnessione.
const FIRST_WAIT_MS = 1000;
const MAX_WAIT_MS = 15000;

export const liveUrl = (location) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=panel`;

export function connectLive({
  url, onState, onStatus = () => {}, WebSocketImpl = globalThis.WebSocket, setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  let socket = null;
  let timer = null;
  let closed = false;
  let wait = FIRST_WAIT_MS;

  function open() {
    const ws = new WebSocketImpl(url);
    socket = ws;
    ws.onopen = () => {
      wait = FIRST_WAIT_MS;
      onStatus('online');
    };
    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg?.type === 'state') onState(msg.state);
    };
    ws.onclose = (ev) => {
      if (socket === ws) socket = null;
      if (closed) return;
      // 1008: sessione non valida, bisogna rifare l'accesso.
      if (ev?.code === 1008) {
        onStatus('denied');
        return;
      }
      onStatus('offline');
      timer = setTimer(() => {
        timer = null;
        open();
      }, wait);
      wait = Math.min(wait * 2, MAX_WAIT_MS);
    };
  }

  open();
  return {
    close() {
      closed = true;
      clearTimer(timer);
      timer = null;
      socket?.close();
    },
  };
}
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/panel-ui/api.test.js test/panel-ui/live.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add panel/api.js panel/live.js test/panel-ui/api.test.js test/panel-ui/live.test.js
git commit -m "Pannello: richieste alle API con errori in italiano, stato in diretta con riconnessione

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Componenti comuni

**Files:**
- Create: `panel/ui.js`
- Test: `test/panel-ui/ui.test.js`

**Interfaces:**
- Produces: `useDraft(serverValue)` → `{ value, dirty, set(v), reset() }` (bozza locale; `value` è la bozza o il valore del server); `SaveBar({ dirty, busy, onSave, onCancel })` (pulsanti "Annulla" e "Salva", nulla se non `dirty`); `ConfirmButton({ label, question, className, onConfirm })` (primo tocco → domanda con "No" e "Sì, <label minuscolo>"); `Toggle({ checked, label, onChange(boolean) })`; `ParamControl({ name, def, value, onChange(value) })` per i tipi `number` (cursore se ha min e max, altrimenti campo numerico), `color`, `boolean`, `choice`, `text`; `Card({ title, children })`; `Rows({ rows: [[etichetta, valore]] })`.

- [ ] **Step 1: Scrivi i test che falliscono** — `test/panel-ui/ui.test.js`:

```js
import { mount, html, settle, click, setValue, setChecked, button, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useDraft, SaveBar, ConfirmButton, Toggle, ParamControl, Card, Rows } from '../../panel/ui.js';

test('useDraft e SaveBar: la barra compare solo con modifiche; Annulla torna al valore del server', async () => {
  const saved = [];
  function Editor({ server }) {
    const d = useDraft(server);
    return html`<div><span id="v">${d.value.n}</span><button onClick=${() => d.set({ n: d.value.n + 1 })}>più</button>
      <${SaveBar} dirty=${d.dirty} busy=${false} onSave=${() => saved.push(d.value)} onCancel=${d.reset} /></div>`;
  }
  const root = mount(html`<${Editor} server=${{ n: 1 }} />`);
  assert.equal(button(root, 'Salva'), null);
  click(button(root, 'più'));
  await settle();
  assert.equal(root.querySelector('#v').textContent, '2');
  click(button(root, 'Salva'));
  assert.deepEqual(saved, [{ n: 2 }]);
  click(button(root, 'Annulla'));
  await settle();
  assert.equal(root.querySelector('#v').textContent, '1');
  assert.equal(button(root, 'Salva'), null);
});

test('ConfirmButton: chiede conferma; "No" annulla, "Sì" conferma', async () => {
  let done = 0;
  const root = mount(html`<${ConfirmButton} label="Spegni l'opera" question="Spegnere?" className="danger" onConfirm=${() => done++} />`);
  click(button(root, "Spegni l'opera"));
  await settle();
  assert.match(text(root), /Spegnere\?/);
  click(button(root, 'No'));
  await settle();
  assert.equal(done, 0);
  click(button(root, "Spegni l'opera"));
  await settle();
  click(button(root, "Sì, spegni l'opera"));
  await settle();
  assert.equal(done, 1);
  assert.ok(button(root, "Spegni l'opera"));
});

test('Toggle e controlli dei parametri per ogni tipo', async () => {
  const got = [];
  const on = (name) => (v) => got.push([name, v]);
  const root = mount(html`<div>
    <${Toggle} checked=${true} label="attiva" onChange=${on('toggle')} />
    <${ParamControl} name="speed" def=${{ type: 'number', label: 'Velocità', min: 0, max: 2, step: 0.1, unit: '×', default: 1 }} value=${1} onChange=${on('speed')} />
    <${ParamControl} name="n" def=${{ type: 'number', label: 'Numero', min: null, max: null, step: null, unit: null, default: 3 }} value=${3} onChange=${on('n')} />
    <${ParamControl} name="tint" def=${{ type: 'color', label: 'Colore', default: '#ff7800' }} value="#ff7800" onChange=${on('tint')} />
    <${ParamControl} name="rain" def=${{ type: 'boolean', label: 'Pioggia', default: false }} value=${false} onChange=${on('rain')} />
    <${ParamControl} name="mode" def=${{ type: 'choice', label: 'Modo', options: ['onde', 'punti'], default: 'onde' }} value="onde" onChange=${on('mode')} />
    <${ParamControl} name="word" def=${{ type: 'text', label: 'Parola', default: 'ciao' }} value="ciao" onChange=${on('word')} />
  </div>`);
  assert.match(text(root), /Velocità/);
  assert.match(text(root), /1 ×/);
  setChecked(root.querySelector('input[role="switch"]'), false);
  setValue(root.querySelector('#param-speed'), '1.5', 'input');
  setValue(root.querySelector('#param-n'), '7');
  setValue(root.querySelector('#param-tint'), '#00ff00', 'input');
  setChecked(root.querySelectorAll('input[role="switch"]')[1], true);
  setValue(root.querySelector('#param-mode'), 'punti');
  setValue(root.querySelector('#param-word'), 'mare');
  await settle();
  assert.deepEqual(got, [['toggle', false], ['speed', 1.5], ['n', 7], ['tint', '#00ff00'], ['rain', true], ['mode', 'punti'], ['word', 'mare']]);
  assert.equal(root.querySelector('#param-speed').type, 'range');
  assert.equal(root.querySelector('#param-n').type, 'number');
});

test('Card e Rows', () => {
  const root = mount(html`<${Card} title="Opera"><${Rows} rows=${[['Scena', 'Barre'], ['Segnale', 'adesso']]} /></${Card}>`);
  assert.equal(root.querySelector('h2').textContent, 'Opera');
  assert.deepEqual([...root.querySelectorAll('dt')].map((e) => e.textContent), ['Scena', 'Segnale']);
  assert.deepEqual([...root.querySelectorAll('dd')].map((e) => e.textContent), ['Barre', 'adesso']);
});
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Run: `node --test test/panel-ui/ui.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND` (`panel/ui.js`).

- [ ] **Step 3: Implementa `panel/ui.js`**

```js
import { html, useState } from '#preact';

// Bozza locale di un valore del server: si modifica senza toccare il server finché non si salva.
export function useDraft(server) {
  const [draft, setDraft] = useState(null);
  const value = draft ?? server;
  return {
    value,
    dirty: draft !== null && JSON.stringify(draft) !== JSON.stringify(server),
    set: setDraft,
    reset: () => setDraft(null),
  };
}

export function SaveBar({ dirty, busy, onSave, onCancel }) {
  if (!dirty) return null;
  return html`<div class="savebar" role="region" aria-label="Modifiche da salvare">
    <span>Modifiche non salvate</span>
    <button class="ghost" disabled=${busy} onClick=${onCancel}>Annulla</button>
    <button class="primary" disabled=${busy} onClick=${onSave}>Salva</button>
  </div>`;
}

// Pulsante con conferma dentro la pagina (niente finestre del browser).
export function ConfirmButton({ label, question, className = '', onConfirm }) {
  const [asking, setAsking] = useState(false);
  if (!asking) return html`<button class=${className} onClick=${() => setAsking(true)}>${label}</button>`;
  return html`<div class="confirm" role="alertdialog">
    <p>${question}</p>
    <div class="row">
      <button class="ghost" onClick=${() => setAsking(false)}>No</button>
      <button class=${className} onClick=${() => { setAsking(false); onConfirm(); }}>Sì, ${label.toLowerCase()}</button>
    </div>
  </div>`;
}

export function Toggle({ checked, label, onChange }) {
  return html`<label class="toggle">
    <input type="checkbox" role="switch" checked=${checked} onChange=${(e) => onChange(e.target.checked)} />
    <span>${label}</span>
  </label>`;
}

const fmt = (v) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2))));

// Controllo guidato di un parametro dichiarato dalla scena (spec del pannello §3.1).
export function ParamControl({ name, def, value, onChange }) {
  const id = `param-${name}`;
  const label = html`<label for=${id}>${def.label}</label>`;
  if (def.type === 'number' && def.min !== null && def.max !== null) {
    const step = def.step ?? (def.max - def.min) / 100;
    return html`<div class="param">${label}
      <div class="row">
        <input id=${id} type="range" min=${def.min} max=${def.max} step=${step} value=${value}
          onInput=${(e) => onChange(Number(e.target.value))} />
        <output for=${id}>${fmt(value)}${def.unit ? ` ${def.unit}` : ''}</output>
      </div>
    </div>`;
  }
  if (def.type === 'number') {
    return html`<div class="param">${label}
      <input id=${id} type="number" step=${def.step ?? 'any'} value=${value} onChange=${(e) => onChange(Number(e.target.value))} />
    </div>`;
  }
  if (def.type === 'color') {
    return html`<div class="param">${label}<input id=${id} type="color" value=${value} onInput=${(e) => onChange(e.target.value)} /></div>`;
  }
  if (def.type === 'boolean') {
    return html`<div class="param"><${Toggle} checked=${value} label=${def.label} onChange=${onChange} /></div>`;
  }
  if (def.type === 'choice') {
    return html`<div class="param">${label}
      <select id=${id} onChange=${(e) => onChange(e.target.value)}>
        ${def.options.map((o) => html`<option value=${o} selected=${o === value}>${o}</option>`)}
      </select>
    </div>`;
  }
  return html`<div class="param">${label}<input id=${id} type="text" value=${value} onChange=${(e) => onChange(e.target.value)} /></div>`;
}

export function Card({ title, children }) {
  return html`<section class="card">${title ? html`<h2>${title}</h2>` : null}${children}</section>`;
}

export function Rows({ rows }) {
  return html`<dl class="rows">${rows.map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>`;
}
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/panel-ui/ui.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add panel/ui.js test/panel-ui/ui.test.js
git commit -m "Pannello: componenti comuni (bozza e barra Salva, conferma, interruttore, controlli dei parametri)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Scheda Opera

**Files:**
- Create: `panel/tabs/opera.js`
- Test: `test/panel-ui/opera.test.js`

**Interfaces:**
- Consumes: `operaSentence`, `remaining` (Task 1); `ConfirmButton`, `Card` (Task 4); `api.operaOff/operaOn/brightness/sceneNext/sceneShow` (Task 3).
- Produces: `OperaTab({ state, api, notify })`. `notify({ text, error? })` mostra un messaggio. Anteprima: `<img src="/api/panel/thumbnail?t=<thumbnailAt>">`. Cursore della luminosità 0–100 a passi di 5, mandato al rilascio (`change`); disattivato con l'opera spenta.

- [ ] **Step 1: Scrivi i test che falliscono** — `test/panel-ui/opera.test.js`:

```js
import { mount, html, settle, click, setValue, button, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OperaTab } from '../../panel/tabs/opera.js';
import { makeState, fakeApi } from './fixtures.js';

function show(state, api = fakeApi()) {
  const notes = [];
  const root = mount(html`<${OperaTab} state=${state} api=${api} notify=${(n) => notes.push(n)} />`);
  return { root, api, notes };
}

test('anteprima, frase dello stato, scena corrente e tempo rimasto', () => {
  const { root } = show(makeState());
  assert.match(root.querySelector('img').getAttribute('src'), /^\/api\/panel\/thumbnail\?t=2026-10-26T09%3A59%3A58\.000Z$/);
  assert.match(text(root), /Accesa · 100% · fino alle 17:31, poi 40%/);
  assert.match(text(root), /Scena: Barre dei sensori/);
  assert.match(text(root), /ancora 3 min/);
  assert.match(text(show(makeState({ thumbnailAt: null })).root), /Anteprima non ancora disponibile/);
  const trial = makeState({ playlist: { status: { trial: { scene: 'orbita.js', params: {}, endsAt: '2026-10-26T10:05:00.000Z' } } } });
  assert.match(text(show(trial).root), /Scena: Orbita \(in prova\)/);
});

test('spegnere chiede conferma; con l\'opera spenta c\'è "Riaccendi" senza conferma', async () => {
  const { root, api, notes } = show(makeState());
  click(button(root, "Spegni l'opera"));
  await settle();
  assert.deepEqual(api.calls, []);
  click(button(root, "Sì, spegni l'opera"));
  await settle();
  assert.deepEqual(api.calls, [['operaOff']]);
  assert.deepEqual(notes, [{ text: 'Opera spenta' }]);
  const off = makeState({ opera: { on: false, brightness: null, origin: 'manual-off', until: null, next: null, manual: { off: '2026-10-26T09:00:00.000Z' } } });
  const s = show(off);
  click(button(s.root, "Riaccendi l'opera"));
  await settle();
  assert.deepEqual(s.api.calls, [['operaOn']]);
  assert.equal(s.root.querySelector('#luminosita').disabled, true);
});

test('luminosità: mandata al rilascio; "Torna agli orari" solo con la luminosità a mano', async () => {
  const { root, api } = show(makeState());
  const slider = root.querySelector('#luminosita');
  assert.equal(slider.value, '100');
  assert.equal(button(root, 'Torna agli orari'), null);
  setValue(slider, '60', 'input');
  await settle();
  assert.match(text(root), /Luminosità 60%/);
  assert.deepEqual(api.calls, []);
  setValue(slider, '60', 'change');
  await settle();
  assert.deepEqual(api.calls, [['brightness', 0.6]]);
  const manual = show(makeState({ opera: { origin: 'manual-brightness', brightness: 0.6, manual: { brightness: { value: 0.6, until: null } } } }));
  click(button(manual.root, 'Torna agli orari'));
  await settle();
  assert.deepEqual(manual.api.calls, [['brightness', null]]);
});

test('prossima scena e scegli una scena; un errore del server diventa un messaggio', async () => {
  const api = fakeApi({ sceneShow: async () => { const e = new Error('scena non trovata: orbita.js'); e.status = 400; throw e; } });
  const { root, notes } = show(makeState(), api);
  click(button(root, 'Prossima'));
  await settle();
  setValue(root.querySelector('select[aria-label="Scegli una scena"]'), 'orbita.js');
  await settle();
  assert.deepEqual(api.calls, [['sceneNext'], ['sceneShow', 'orbita.js']]);
  assert.deepEqual(notes.at(-1), { text: 'scena non trovata: orbita.js', error: true });
});
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Run: `node --test test/panel-ui/opera.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implementa `panel/tabs/opera.js`**

```js
import { html, useState } from '#preact';
import { operaSentence, remaining } from '../format.js';
import { ConfirmButton, Card } from '../ui.js';

// Scheda Opera: anteprima, stato in una frase, spegni/riaccendi, luminosità, scena (spec del pannello §6.2).
export function OperaTab({ state, api, notify }) {
  const { opera, playlist, scenes, thumbnailAt } = state;
  const timezone = state.schedule.config.timezone;
  const [level, setLevel] = useState(null); // valore del cursore mentre lo si muove

  async function run(action, ok) {
    try {
      await action();
      if (ok) notify({ text: ok });
    } catch (err) {
      notify({ text: err.message, error: true });
    }
  }

  const nameOf = (file) => scenes.find((s) => s.file === file)?.name ?? file ?? '—';
  const trial = playlist.status.trial;
  const current = trial ? `${nameOf(trial.scene)} (in prova)` : nameOf(playlist.status.scene);
  const shown = Math.round((level ?? opera.brightness ?? 0) * 100);

  return html`<div class="tab tab-opera">
    <div class="preview">
      ${thumbnailAt
        ? html`<img alt="Anteprima dell'opera" src=${`/api/panel/thumbnail?t=${encodeURIComponent(thumbnailAt)}`} />`
        : html`<p class="muted">Anteprima non ancora disponibile</p>`}
    </div>
    <div class="controls">
      <p class="sentence">${operaSentence(opera, timezone)}</p>
      ${opera.on
        ? html`<${ConfirmButton} className="big danger" label="Spegni l'opera"
            question="L'opera resta spenta finché non la riaccendi, anche se il Mac si riavvia. Spegnere?"
            onConfirm=${() => run(api.operaOff, 'Opera spenta')} />`
        : html`<button class="big ok" onClick=${() => run(api.operaOn, 'Opera riaccesa')}>Riaccendi l'opera</button>`}
      <${Card} title=${null}>
        <label for="luminosita">Luminosità ${shown}%</label>
        <input id="luminosita" type="range" min="0" max="100" step="5" value=${shown} disabled=${!opera.on}
          onInput=${(e) => setLevel(Number(e.target.value) / 100)}
          onChange=${(e) => {
            const v = Number(e.target.value) / 100;
            setLevel(null);
            run(() => api.brightness(v), `Luminosità ${Math.round(v * 100)}% fino al prossimo cambio degli orari`);
          }} />
        ${opera.origin === 'manual-brightness'
          ? html`<button class="ghost" onClick=${() => run(() => api.brightness(null), 'Di nuovo con gli orari')}>Torna agli orari</button>`
          : null}
      </${Card}>
      <${Card} title=${`Scena: ${current}`}>
        ${playlist.status.endsAt && !trial ? html`<p class="muted">${remaining(playlist.status.endsAt, state.generatedAt)}</p>` : null}
        <div class="row">
          <button onClick=${() => run(api.sceneNext, 'Scena successiva')}>Prossima</button>
          <select aria-label="Scegli una scena" onChange=${(e) => {
            const file = e.target.value;
            e.target.value = '';
            if (file) run(() => api.sceneShow(file), `Ora: ${nameOf(file)}`);
          }}>
            <option value="">Scegli…</option>
            ${scenes.map((s) => html`<option value=${s.file}>${s.name}</option>`)}
          </select>
        </div>
      </${Card}>
    </div>
  </div>`;
}
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/panel-ui/opera.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add panel/tabs/opera.js test/panel-ui/opera.test.js
git commit -m "Pannello: scheda Opera (anteprima, stato in una frase, spegni con conferma, luminosità, scena)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Scheda Scene

**Files:**
- Create: `panel/tabs/scene.js`
- Test: `test/panel-ui/scene.test.js`

**Interfaces:**
- Consumes: `useDraft`, `SaveBar`, `Toggle`, `ParamControl`, `Card` (Task 4); `api.savePlaylist/trial/trialEnd` (Task 3).
- Produces: `SceneTab({ state, api, notify, delayMs = 250 })`. Playlist in bozza: minuti, interruttore "attiva", ↑ ↓, togli, aggiungi. Tocco sul nome di una voce → prova dal vivo: `api.trial(scene, params)` subito, poi a ogni modifica dei parametri dopo `delayMs` di calma; "Salva nella playlist" → `api.trialEnd()` e `api.savePlaylist(config con i nuovi parametri)`; "Annulla" → `api.trialEnd()`. Se il server dice che la prova è finita (`state.playlist.status.trial === null`) il riquadro si chiude.

- [ ] **Step 1: Scrivi i test che falliscono** — `test/panel-ui/scene.test.js`:

```js
import { mount, html, settle, click, setValue, setChecked, button, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SceneTab } from '../../panel/tabs/scene.js';
import { makeState, fakeApi } from './fixtures.js';

function show(state, api = fakeApi()) {
  const notes = [];
  const root = mount(html`<${SceneTab} state=${state} api=${api} notify=${(n) => notes.push(n)} delayMs=${0} />`);
  return { root, api, notes };
}

const items = (root) => [...root.querySelectorAll('ol.playlist > li')];

test('playlist: nomi dal catalogo, minuti, attiva; Salva compare solo con modifiche', async () => {
  const { root, api, notes } = show(makeState());
  assert.deepEqual(items(root).map((li) => li.querySelector('.name').textContent), ['Barre dei sensori', 'Orbita']);
  assert.equal(button(root, 'Salva'), null);
  setValue(root.querySelector('input[aria-label="Minuti per Orbita"]'), '8');
  setChecked(items(root)[0].querySelector('input[role="switch"]'), false);
  await settle();
  click(button(root, 'Salva'));
  await settle();
  assert.deepEqual(api.calls, [['savePlaylist', {
    defaultMinutes: 5,
    items: [
      { scene: 'barre.js', minutes: 5, params: { pulse: 0.3 }, enabled: false },
      { scene: 'orbita.js', minutes: 8, params: {}, enabled: true },
    ],
  }]]);
  assert.deepEqual(notes, [{ text: 'Playlist salvata' }]);
});

test('riordino con le frecce, togli, aggiungi; Annulla torna alla playlist del server', async () => {
  const { root, api } = show(makeState());
  click(items(root)[1].querySelector('button[aria-label="Sposta su"]'));
  await settle();
  assert.equal(items(root)[0].querySelector('.name').textContent, 'Orbita');
  click(items(root)[0].querySelector('button[aria-label="Togli Orbita"]'));
  await settle();
  setValue(root.querySelector('select[aria-label="Aggiungi una scena"]'), 'orbita.js');
  await settle();
  assert.deepEqual(items(root).map((li) => li.querySelector('.name').textContent), ['Barre dei sensori', 'Orbita']);
  assert.equal(root.querySelectorAll('input[aria-label="Minuti per Orbita"]')[0].value, '5'); // nuova voce: minuti predefiniti
  click(button(root, 'Annulla'));
  await settle();
  assert.equal(root.querySelector('input[aria-label="Minuti per Orbita"]').value, '3');
  assert.deepEqual(api.calls, []);
});

test('playlist vuota: spiegazione', () => {
  const { root } = show(makeState({ playlist: { config: { items: [] } } }));
  assert.match(text(root), /girano tutte le scene in ordine alfabetico, 5 minuti ciascuna/);
});

test('prova dal vivo: parametri mandati all\'opera, poi salvati nella voce', async () => {
  const { root, api, notes } = show(makeState());
  click(items(root)[0].querySelector('button.name'));
  await settle();
  assert.deepEqual(api.calls, [['trial', 'barre.js', { pulse: 0.3 }]]);
  assert.match(text(root), /Prova: Barre dei sensori/);
  setValue(root.querySelector('#param-pulse'), '0.8', 'input');
  await settle();
  assert.deepEqual(api.calls.at(-1), ['trial', 'barre.js', { pulse: 0.8 }]);
  click(button(root, 'Salva nella playlist'));
  await settle();
  assert.deepEqual(api.calls.slice(-2), [
    ['trialEnd'],
    ['savePlaylist', { defaultMinutes: 5, items: [
      { scene: 'barre.js', minutes: 5, params: { pulse: 0.8 }, enabled: true },
      { scene: 'orbita.js', minutes: 3, params: {}, enabled: true },
    ] }],
  ]);
  assert.deepEqual(notes.at(-1), { text: 'Playlist salvata' });
  assert.doesNotMatch(text(root), /Prova:/);
});

test('prova annullata; riquadro chiuso se la prova finisce sul server; scena senza parametri', async () => {
  const state = makeState();
  const api = fakeApi();
  const notes = [];
  const root = mount(html`<${SceneTab} state=${state} api=${api} notify=${(n) => notes.push(n)} delayMs=${0} />`);
  click(items(root)[1].querySelector('button.name'));
  await settle();
  assert.match(text(root), /Questa scena non ha parametri regolabili|Velocità/);
  click(button(root, 'Annulla la prova'));
  await settle();
  assert.deepEqual(api.calls.at(-1), ['trialEnd']);
  assert.doesNotMatch(text(root), /Prova:/);

  // La prova finisce sul server (scaduta): il riquadro si chiude da solo.
  const { render } = await import('#preact');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const trialState = makeState({ playlist: { status: { trial: { scene: 'barre.js', params: {}, endsAt: '2026-10-26T10:05:00.000Z' } } } });
  const draw = (st) => render(html`<${SceneTab} state=${st} api=${fakeApi()} notify=${() => {}} delayMs=${0} />`, host);
  draw(makeState());
  click(items(host)[0].querySelector('button.name'));
  await settle();
  draw(trialState);
  await settle();
  assert.match(text(host), /Prova: Barre/);
  draw(makeState());
  await settle();
  assert.doesNotMatch(text(host), /Prova:/);
  render(null, host);
  const noParams = makeState({ scenes: [{ file: 'barre.js', name: 'Barre', params: {} }, { file: 'orbita.js', name: 'Orbita', params: {} }] });
  const r3 = mount(html`<${SceneTab} state=${noParams} api=${fakeApi()} notify=${() => {}} delayMs=${0} />`);
  click(items(r3)[0].querySelector('button.name'));
  await settle();
  assert.match(text(r3), /Questa scena non ha parametri regolabili/);
});
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Run: `node --test test/panel-ui/scene.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implementa `panel/tabs/scene.js`**

```js
import { html, useState, useRef, useEffect } from '#preact';
import { useDraft, SaveBar, Toggle, ParamControl, Card } from '../ui.js';

// Scheda Scene: playlist in bozza e prova dal vivo dei parametri (spec del pannello §3.3, §3.4, §6.2).
export function SceneTab({ state, api, notify, delayMs = 250 }) {
  const { playlist, scenes } = state;
  const draft = useDraft(playlist.config);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState(null); // indice della voce in prova
  const [params, setParams] = useState({});
  const timer = useRef(null);
  const config = draft.value;
  const items = config.items;
  const byFile = new Map(scenes.map((s) => [s.file, s]));
  const nameOf = (file) => byFile.get(file)?.name ?? file;
  const fail = (err) => notify({ text: err.message, error: true });

  // La prova è finita sul server (scaduta o annullata altrove): si chiude il riquadro.
  const sawTrial = useRef(false);
  useEffect(() => {
    if (playlist.status.trial) sawTrial.current = true;
    else if (sawTrial.current) {
      sawTrial.current = false;
      setEditing(null);
    }
  }, [playlist.status.trial]);
  useEffect(() => () => clearTimeout(timer.current), []);

  const setItems = (next) => draft.set({ ...config, items: next });
  const update = (i, patch) => setItems(items.map((it, k) => (k === i ? { ...it, ...patch } : it)));
  const move = (i, d) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[i], next[j]] = [next[j], next[i]];
    setItems(next);
  };

  async function save(next = config) {
    setBusy(true);
    try {
      await api.savePlaylist(next);
      draft.reset();
      notify({ text: 'Playlist salvata' });
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  }

  function startTrial(i) {
    const it = items[i];
    clearTimeout(timer.current);
    setEditing(i);
    setParams({ ...it.params });
    api.trial(it.scene, it.params).catch(fail);
  }

  function changeParam(key, value) {
    const next = { ...params, [key]: value };
    setParams(next);
    const scene = items[editing].scene;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => api.trial(scene, next).catch(fail), delayMs);
  }

  async function keepTrial() {
    const next = { ...config, items: items.map((it, k) => (k === editing ? { ...it, params } : it)) };
    clearTimeout(timer.current);
    setEditing(null);
    await api.trialEnd().catch(() => {});
    await save(next);
  }

  async function cancelTrial() {
    clearTimeout(timer.current);
    setEditing(null);
    try {
      await api.trialEnd();
      notify({ text: 'Prova annullata' });
    } catch (err) {
      fail(err);
    }
  }

  const trialScene = editing !== null ? byFile.get(items[editing]?.scene) : null;
  const defs = trialScene?.params ?? {};

  return html`<div class="tab tab-scene">
    <${Card} title="Playlist">
      ${items.length === 0
        ? html`<p class="muted">Playlist vuota: girano tutte le scene in ordine alfabetico, ${config.defaultMinutes} minuti ciascuna.</p>`
        : html`<ol class="playlist">${items.map((it, i) => html`<li class=${it.enabled ? '' : 'off'}>
            <button class="name link" onClick=${() => startTrial(i)}>${nameOf(it.scene)}</button>
            <label class="minutes">min
              <input type="number" min="1" step="1" value=${it.minutes} aria-label=${`Minuti per ${nameOf(it.scene)}`}
                onChange=${(e) => update(i, { minutes: Number(e.target.value) })} />
            </label>
            <${Toggle} checked=${it.enabled} label="attiva" onChange=${(v) => update(i, { enabled: v })} />
            <span class="order">
              <button class="ghost" aria-label="Sposta su" disabled=${i === 0} onClick=${() => move(i, -1)}>↑</button>
              <button class="ghost" aria-label="Sposta giù" disabled=${i === items.length - 1} onClick=${() => move(i, 1)}>↓</button>
              <button class="ghost" aria-label=${`Togli ${nameOf(it.scene)}`} onClick=${() => setItems(items.filter((_, k) => k !== i))}>✕</button>
            </span>
          </li>`)}</ol>`}
      <select aria-label="Aggiungi una scena" onChange=${(e) => {
        const file = e.target.value;
        e.target.value = '';
        if (file) setItems([...items, { scene: file, minutes: config.defaultMinutes, params: {}, enabled: true }]);
      }}>
        <option value="">+ Aggiungi una scena…</option>
        ${scenes.map((s) => html`<option value=${s.file}>${s.name}</option>`)}
      </select>
      <p class="muted">Tocca il nome di una scena per provarne i parametri sull'opera.</p>
    </${Card}>
    ${editing !== null && items[editing]
      ? html`<${Card} title=${`Prova: ${nameOf(items[editing].scene)}`}>
          <p class="muted">L'opera mostra questa scena mentre regoli. "Salva nella playlist" tiene i valori; senza modifiche per 5 minuti la prova finisce da sola.</p>
          ${Object.keys(defs).length === 0
            ? html`<p>Questa scena non ha parametri regolabili.</p>`
            : Object.entries(defs).map(([key, def]) => html`<${ParamControl} name=${key} def=${def}
                value=${params[key] ?? def.default} onChange=${(v) => changeParam(key, v)} />`)}
          <div class="row">
            <button class="ghost" onClick=${cancelTrial}>Annulla la prova</button>
            <button class="primary" onClick=${keepTrial}>Salva nella playlist</button>
          </div>
        </${Card}>`
      : null}
    <${SaveBar} dirty=${draft.dirty} busy=${busy} onSave=${() => save()} onCancel=${draft.reset} />
  </div>`;
}
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/panel-ui/scene.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add panel/tabs/scene.js test/panel-ui/scene.test.js
git commit -m "Pannello: scheda Scene (playlist in bozza con frecce, attiva, minuti; prova dal vivo dei parametri)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Scheda Orari

**Files:**
- Create: `panel/tabs/orari.js`
- Test: `test/panel-ui/orari.test.js`

**Interfaces:**
- Consumes: `clock`, `pct` (Task 1); tutte le funzioni di `schedule-edit.js` (Task 2); `useDraft`, `SaveBar`, `Card` (Task 4); `api.saveSchedule` (Task 3).
- Produces: `OrariTab({ state, api, notify })`. In alto la giornata di oggi (programma, alba, tramonto, barra). Due viste: "Calendario" (mese con giorni colorati per programma, tocco → riquadro con i programmi e "solo questo giorno" / "tutti i <giorno>", "Applica") e "Programmi" (elenco, Modifica, Predefinito, Elimina, nuovo programma; modifica dei cambi). Tutto in bozza; "Salva" → `api.saveSchedule(bozza)`.

- [ ] **Step 1: Scrivi i test che falliscono** — `test/panel-ui/orari.test.js`:

```js
import { mount, html, settle, click, setValue, submit, button, buttonLike, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OrariTab } from '../../panel/tabs/orari.js';
import { makeState, fakeApi } from './fixtures.js';

function show(state = makeState(), api = fakeApi()) {
  const notes = [];
  const root = mount(html`<${OrariTab} state=${state} api=${api} notify=${(n) => notes.push(n)} />`);
  return { root, api, notes };
}

const day = (root, label) => root.querySelector(`button[aria-label^="${label}"]`);

test('oggi: programma, alba e tramonto, barra delle 24 ore; calendario del mese di oggi', () => {
  const { root } = show();
  assert.match(text(root), /Oggi · Normale/);
  assert.match(text(root), /Alba 06:50 · tramonto 17:31/);
  assert.ok(root.querySelectorAll('.bar span').length >= 3);
  assert.match(text(root), /ottobre 2026/);
  assert.ok(day(root, 'lunedì 26: Normale'));
  assert.ok(day(root, 'lunedì 26').classList.contains('today'));
});

test('calendario: un giorno su un altro programma, poi Salva', async () => {
  const { root, api, notes } = show();
  click(day(root, 'sabato 31'));
  await settle();
  click(button(root, 'Evento'));
  click(button(root, 'Applica'));
  await settle();
  assert.ok(day(root, 'sabato 31: Evento'));
  click(button(root, 'Salva'));
  await settle();
  assert.equal(api.calls[0][0], 'saveSchedule');
  assert.deepEqual(api.calls[0][1].dates, { '2026-10-31': 'Evento' });
  assert.deepEqual(notes, [{ text: 'Orari salvati' }]);
});

test('calendario: tutte le domeniche; mese successivo', async () => {
  const { root, api } = show();
  click(day(root, 'domenica 25'));
  await settle();
  click(button(root, 'Evento'));
  click(button(root, 'tutte le domeniche'));
  click(button(root, 'Applica'));
  await settle();
  click(root.querySelector('button[aria-label="Mese successivo"]'));
  await settle();
  assert.match(text(root), /novembre 2026/);
  assert.ok(day(root, 'domenica 1: Evento'));
  click(button(root, 'Salva'));
  await settle();
  assert.deepEqual(api.calls[0][1].weekdays, { sun: 'Evento' });
});

test('programmi: nuovo, modifica di un cambio, eliminare il predefinito non si può', async () => {
  const { root, api, notes } = show();
  click(button(root, 'Programmi'));
  await settle();
  assert.match(text(root), /Normale.*predefinito/);
  click(root.querySelector('button[aria-label="Elimina Normale"]'));
  await settle();
  assert.match(notes.at(-1).text, /predefinito/);
  setValue(root.querySelector('input[aria-label="Nome del nuovo programma"]'), 'Festa', 'input');
  submit(root.querySelector('form.new-program'));
  await settle();
  assert.match(text(root), /Programma "Festa"/);
  const levels = root.querySelectorAll('select[aria-label="Luminosità"]');
  setValue(levels[0], 'spenta');
  await settle();
  click(buttonLike(root, 'aggiungi un cambio'));
  await settle();
  click(button(root, 'Salva'));
  await settle();
  const saved = api.calls[0][1];
  assert.equal(saved.programs.Festa[0].blackout, true);
  assert.equal(saved.programs.Festa.length, 4);
  assert.deepEqual(saved.programs.Normale, makeState().schedule.config.programs.Normale);
});

test('modifica di un cambio: ora, alba con scarto; errore del server mostrato', async () => {
  const api = fakeApi({ saveSchedule: async () => { const e = new Error('orari: programma "Normale", cambio 1: from deve essere "HH:MM"'); e.status = 400; throw e; } });
  const { root, notes } = show(makeState(), api);
  click(button(root, 'Programmi'));
  await settle();
  click(root.querySelector('button[aria-label="Modifica Normale"]'));
  await settle();
  setValue(root.querySelectorAll('input[aria-label="Ora"]')[0], '08:15');
  await settle();
  setValue(root.querySelectorAll('select[aria-label="Quando"]')[0], 'sunrise');
  await settle();
  setValue(root.querySelector('input[aria-label="Minuti di scarto"]'), '-15');
  await settle();
  click(button(root, 'Salva'));
  await settle();
  assert.equal(api.calls[0][1].programs.Normale[0].from, 'sunrise-15');
  assert.equal(notes.at(-1).error, true);
  assert.ok(button(root, 'Salva'), 'la bozza resta dopo un errore');
});
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Run: `node --test test/panel-ui/orari.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implementa `panel/tabs/orari.js`**

```js
import { html, useState } from '#preact';
import { clock, pct } from '../format.js';
import { useDraft, SaveBar, Card } from '../ui.js';
import {
  monthGrid, shiftMonth, programOf, assignDay, weekdayOf, WEEKDAY_NAMES, WEEKDAY_EVERY, programColors, usage,
  addProgram, renameProgram, deleteProgram, setDefault, setChanges, parseFrom, formatFrom, changeMinutes,
  localMinutes, barSegments,
} from '../schedule-edit.js';

const MONTHS = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const LEVELS = Array.from({ length: 20 }, (_, i) => (i + 1) / 20);

function Bar({ points }) {
  return html`<div class="bar" role="img" aria-label="Luminosità nelle 24 ore">
    ${barSegments(points).map((s) => html`<span class=${s.level === null ? 'off' : ''}
      style=${`flex:${s.end - s.start};${s.level === null ? '' : `opacity:${0.25 + 0.75 * s.level}`}`}></span>`)}
  </div>
  <div class="ticks"><span>0</span><span>6</span><span>12</span><span>18</span><span>24</span></div>`;
}

function Calendar({ schedule, month, setMonth, colors, today, onPick }) {
  const [y, m] = month.split('-').map(Number);
  return html`<${Card} title=${`${MONTHS[m - 1]} ${y}`}>
    <div class="row between">
      <button class="ghost" aria-label="Mese precedente" onClick=${() => setMonth(shiftMonth(month, -1))}>‹</button>
      <button class="ghost" aria-label="Mese successivo" onClick=${() => setMonth(shiftMonth(month, 1))}>›</button>
    </div>
    <div class="cal">
      ${['L', 'M', 'M', 'G', 'V', 'S', 'D'].map((d) => html`<span class="cal-head">${d}</span>`)}
      ${monthGrid(month).flat().map((date) => (date === null
        ? html`<span class="cal-empty"></span>`
        : html`<button class=${`cal-day${date === today ? ' today' : ''}${schedule.dates[date] ? ' special' : ''}`}
            style=${`--program:${colors[programOf(schedule, date)]}`}
            aria-label=${`${WEEKDAY_NAMES[weekdayOf(date)]} ${Number(date.slice(8))}: ${programOf(schedule, date)}`}
            onClick=${() => onPick(date)}>${Number(date.slice(8))}</button>`))}
    </div>
    <p class="legend">${Object.keys(schedule.programs).map((n) => html`<span><i style=${`background:${colors[n]}`}></i>${n}</span>`)}</p>
  </${Card}>`;
}

function DaySheet({ schedule, date, colors, onApply, onClose }) {
  const [program, setProgram] = useState(programOf(schedule, date));
  const [mode, setMode] = useState('day');
  const wd = weekdayOf(date);
  return html`<div class="sheet" role="dialog" aria-label=${`Programma del ${date}`}>
    <h2>${WEEKDAY_NAMES[wd]} ${Number(date.slice(8))} ${MONTHS[Number(date.slice(5, 7)) - 1]}</h2>
    <p class="muted">Programma:</p>
    <div class="chips">${Object.keys(schedule.programs).map((n) => html`<button class="chip" aria-pressed=${n === program}
      style=${`--program:${colors[n]}`} onClick=${() => setProgram(n)}>${n}</button>`)}</div>
    <p class="muted">Vale per:</p>
    <div class="chips">
      <button class="chip" aria-pressed=${mode === 'day'} onClick=${() => setMode('day')}>solo questo giorno</button>
      <button class="chip" aria-pressed=${mode === 'weekday'} onClick=${() => setMode('weekday')}>${WEEKDAY_EVERY[wd]}</button>
    </div>
    <div class="row">
      <button class="ghost" onClick=${onClose}>Chiudi</button>
      <button class="primary" onClick=${() => onApply(program, mode)}>Applica</button>
    </div>
  </div>`;
}

function Programs({ schedule, colors, apply, onEdit }) {
  const [name, setName] = useState('');
  return html`<${Card} title="Programmi">
    <ul class="programs">${Object.keys(schedule.programs).map((n) => {
      const u = usage(schedule, n);
      const used = [u.isDefault ? 'predefinito' : null, ...u.weekdays.map((d) => WEEKDAY_EVERY[d]), u.dates.length ? `${u.dates.length} date` : null]
        .filter(Boolean).join(', ');
      return html`<li>
        <i style=${`background:${colors[n]}`}></i>
        <span class="grow"><strong>${n}</strong> <small class="muted">${used || 'non usato'}</small></span>
        <button class="ghost" aria-label=${`Modifica ${n}`} onClick=${() => onEdit(n)}>Modifica</button>
        ${u.isDefault ? null : html`<button class="ghost" onClick=${() => apply((s) => setDefault(s, n))}>Predefinito</button>`}
        <button class="ghost danger" aria-label=${`Elimina ${n}`} onClick=${() => apply((s) => deleteProgram(s, n))}>Elimina</button>
      </li>`;
    })}</ul>
    <form class="row new-program" onSubmit=${(e) => {
      e.preventDefault();
      if (apply((s) => addProgram(s, name, s.default))) {
        onEdit(name.trim());
        setName('');
      }
    }}>
      <input aria-label="Nome del nuovo programma" placeholder="Nuovo programma (es. Evento)" value=${name}
        onInput=${(e) => setName(e.target.value)} />
      <button type="submit">Aggiungi</button>
    </form>
  </${Card}>`;
}

function ProgramEditor({ schedule, name, apply, pointsOf, onRename, onBack }) {
  const changes = schedule.programs[name];
  if (!changes) return null;
  const set = (list) => apply((s) => setChanges(s, name, list));
  const update = (i, fn) => set(changes.map((c, k) => (k === i ? fn(c) : c)));
  const withLevel = (old, from) => (old.blackout ? { from, blackout: true } : { from, brightness: old.brightness });
  return html`<${Card} title=${`Programma "${name}"`}>
    <label>Nome <input value=${name} aria-label="Nome del programma" onChange=${(e) => {
      const to = e.target.value;
      if (apply((s) => renameProgram(s, name, to))) onRename(to.trim());
    }} /></label>
    <${Bar} points=${pointsOf(changes)} />
    <ul class="changes">${changes.map((c, i) => {
      const f = parseFrom(c.from);
      const levels = c.blackout || LEVELS.includes(c.brightness) ? LEVELS : [...LEVELS, c.brightness].sort((a, b) => a - b);
      return html`<li>
        <select aria-label="Quando" onChange=${(e) => update(i, (old) => withLevel(old, formatFrom({ kind: e.target.value, time: f.time ?? '07:00', offset: 0 })))}>
          <option value="clock" selected=${f.kind === 'clock'}>alle ore</option>
          <option value="sunrise" selected=${f.kind === 'sunrise'}>all'alba</option>
          <option value="sunset" selected=${f.kind === 'sunset'}>al tramonto</option>
        </select>
        ${f.kind === 'clock'
          ? html`<input aria-label="Ora" type="time" value=${f.time} onChange=${(e) => update(i, (old) => withLevel(old, e.target.value))} />`
          : html`<input aria-label="Minuti di scarto" type="number" step="5" value=${f.offset}
              onChange=${(e) => update(i, (old) => withLevel(old, formatFrom({ ...f, offset: Number(e.target.value) })))} /><span class="muted">min</span>`}
        <select aria-label="Luminosità" onChange=${(e) => update(i, (old) => (e.target.value === 'spenta'
          ? { from: old.from, blackout: true }
          : { from: old.from, brightness: Number(e.target.value) }))}>
          <option value="spenta" selected=${c.blackout === true}>spenta</option>
          ${levels.map((l) => html`<option value=${l} selected=${!c.blackout && c.brightness === l}>${pct(l)}</option>`)}
        </select>
        <button class="ghost" aria-label="Togli questo cambio" disabled=${changes.length === 1}
          onClick=${() => set(changes.filter((_, k) => k !== i))}>✕</button>
      </li>`;
    })}</ul>
    <button class="ghost" onClick=${() => set([...changes, { from: '12:00', brightness: 1 }])}>+ aggiungi un cambio</button>
    <p class="muted">Ogni cambio vale fino al successivo; l'ultimo continua dopo mezzanotte.</p>
    <button class="ghost" onClick=${onBack}>‹ Tutti i programmi</button>
  </${Card}>`;
}

// Scheda Orari: giornata di oggi, calendario dei programmi, modifica dei programmi (spec del pannello §6.2).
export function OrariTab({ state, api, notify }) {
  const timezone = state.schedule.config.timezone;
  const draft = useDraft(state.schedule.config);
  const s = draft.value;
  const colors = programColors(s);
  const [view, setView] = useState('calendario');
  const [month, setMonth] = useState(state.today.date.slice(0, 7));
  const [picked, setPicked] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const sun = { sunrise: localMinutes(state.today.sunrise, timezone), sunset: localMinutes(state.today.sunset, timezone) };
  const pointsOf = (changes) => changes.map((c) => ({ minutes: changeMinutes(c.from, sun), level: c.blackout ? null : c.brightness }));

  // Applica una modifica alla bozza; un errore (es. nome già usato) diventa un messaggio.
  function apply(fn) {
    try {
      draft.set(fn(s));
      return true;
    } catch (err) {
      notify({ text: err.message, error: true });
      return false;
    }
  }

  async function save() {
    setBusy(true);
    try {
      await api.saveSchedule(s);
      draft.reset();
      notify({ text: 'Orari salvati' });
    } catch (err) {
      notify({ text: err.message, error: true });
    } finally {
      setBusy(false);
    }
  }

  const todayPoints = state.today.changes.map((c) => ({ minutes: localMinutes(c.at, timezone), level: c.blackout ? null : c.brightness }));

  return html`<div class="tab tab-orari">
    <${Card} title=${`Oggi · ${state.today.program}`}>
      <p class="muted">Alba ${clock(state.today.sunrise, timezone)} · tramonto ${clock(state.today.sunset, timezone)}</p>
      <${Bar} points=${todayPoints} />
    </${Card}>
    <div class="segmented" role="tablist">
      <button aria-pressed=${view === 'calendario'} onClick=${() => setView('calendario')}>Calendario</button>
      <button aria-pressed=${view === 'programmi'} onClick=${() => setView('programmi')}>Programmi</button>
    </div>
    ${view === 'calendario'
      ? html`<${Calendar} schedule=${s} month=${month} setMonth=${setMonth} colors=${colors} today=${state.today.date} onPick=${setPicked} />`
      : editing
        ? html`<${ProgramEditor} schedule=${s} name=${editing} apply=${apply} pointsOf=${pointsOf} onRename=${setEditing} onBack=${() => setEditing(null)} />`
        : html`<${Programs} schedule=${s} colors=${colors} apply=${apply} onEdit=${setEditing} />`}
    ${picked
      ? html`<${DaySheet} schedule=${s} date=${picked} colors=${colors} onClose=${() => setPicked(null)}
          onApply=${(program, mode) => { apply((x) => assignDay(x, picked, program, mode)); setPicked(null); }} />`
      : null}
    <${SaveBar} dirty=${draft.dirty} busy=${busy} onSave=${save} onCancel=${() => { draft.reset(); setEditing(null); }} />
  </div>`;
}
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/panel-ui/orari.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add panel/tabs/orari.js test/panel-ui/orari.test.js
git commit -m "Pannello: scheda Orari (giornata di oggi, calendario dei programmi, modifica dei programmi)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Scheda Stato

**Files:**
- Create: `panel/tabs/stato.js`
- Test: `test/panel-ui/stato.test.js`

**Interfaces:**
- Consumes: `ago`, `clock` (Task 1); `Card`, `Rows` (Task 4); `api.testPattern/changePassword/logout` (Task 3).
- Produces: `StatoTab({ state, api, notify, onLogout })`. Sezioni: Opera (pagina dell'opera: fps, ultimo segnale, scena, errori), VX400, Chrome (supervisore), Dati dei sensori, Eventi (filtro tutti / avvisi / errori, i più recenti in alto), Pattern di prova (app: un pulsante per pattern e "Nessun pattern"; VX400 solo se `patterns.vx400`: numero 0–255, "Prova sul VX400", "VX400 normale"), Account (cambio password, "Esci" → `api.logout()` poi `onLogout()`).

- [ ] **Step 1: Scrivi i test che falliscono** — `test/panel-ui/stato.test.js`:

```js
import { mount, html, settle, click, setValue, submit, button, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StatoTab } from '../../panel/tabs/stato.js';
import { makeState, fakeApi } from './fixtures.js';

function show(state = makeState(), api = fakeApi()) {
  const notes = [];
  let out = 0;
  const root = mount(html`<${StatoTab} state=${state} api=${api} notify=${(n) => notes.push(n)} onLogout=${() => out++} />`);
  return { root, api, notes, logouts: () => out };
}

test('sezioni tecniche: opera, VX400, Chrome, dati', () => {
  const t = text(show().root);
  assert.match(t, /60 fps, ultimo segnale adesso/);
  assert.match(t, /VX400.*Collegato.*sì/);
  assert.match(t, /Ultima risposta.*adesso/);
  assert.match(t, /Chrome.*In funzione.*sì.*Riavvii recenti.*0/);
  assert.match(t, /widata.*ok.*5 min fa/);
  const off = text(show(makeState({ vx400: { enabled: false, connected: false }, supervisor: { enabled: false, error: null }, renderer: null })).root);
  assert.match(off, /VX400.*non configurato/);
  assert.match(off, /Chrome.*supervisore spento/);
  assert.match(off, /nessun segnale/);
});

test('eventi: più recenti in alto, filtro avvisi ed errori', async () => {
  const { root } = show();
  const list = () => [...root.querySelectorAll('ol.events li')].map((li) => li.textContent);
  assert.match(list()[0], /Chrome non avviato/);
  assert.equal(list().length, 3);
  setValue(root.querySelector('select[aria-label="Filtra gli eventi"]'), 'avvisi');
  await settle();
  assert.equal(list().length, 2);
  setValue(root.querySelector('select[aria-label="Filtra gli eventi"]'), 'errori');
  await settle();
  assert.deepEqual(list().length, 1);
});

test('pattern di prova: app e VX400; VX400 nascosto se non configurato', async () => {
  const { root, api } = show();
  click(button(root, 'columns'));
  click(button(root, 'Nessun pattern'));
  setValue(root.querySelector('input[aria-label="Numero del pattern del VX400"]'), '3', 'input');
  await settle();
  click(button(root, 'Prova sul VX400'));
  click(button(root, 'VX400 normale'));
  await settle();
  assert.deepEqual(api.calls, [['testPattern', 'app', 'columns'], ['testPattern', 'app', null], ['testPattern', 'vx400', 3], ['testPattern', 'vx400', null]]);
  assert.equal(button(show(makeState({ patterns: { vx400: false } })).root, 'Prova sul VX400'), null);
});

test('cambio password ed Esci', async () => {
  const s = show();
  setValue(s.root.querySelector('input[aria-label="Password attuale"]'), 'vecchia-password', 'input');
  setValue(s.root.querySelector('input[aria-label="Nuova password"]'), 'nuova-password-1', 'input');
  await settle();
  submit(s.root.querySelector('form.password'));
  await settle();
  assert.deepEqual(s.api.calls, [['changePassword', 'vecchia-password', 'nuova-password-1']]);
  assert.deepEqual(s.notes.at(-1), { text: 'Password cambiata: le altre sessioni sono state chiuse' });
  click(button(s.root, 'Esci'));
  await settle();
  assert.deepEqual(s.api.calls.at(-1), ['logout']);
  assert.equal(s.logouts(), 1);
});
```

- [ ] **Step 2: Esegui il test e verifica che fallisca**

Run: `node --test test/panel-ui/stato.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implementa `panel/tabs/stato.js`**

```js
import { html, useState } from '#preact';
import { ago, clock } from '../format.js';
import { Card, Rows } from '../ui.js';

const yes = (v) => (v ? 'sì' : 'no');

// Scheda Stato: diagnostica tecnica, eventi, pattern di prova, account (spec del pannello §6.2).
export function StatoTab({ state, api, notify, onLogout }) {
  const timezone = state.schedule.config.timezone;
  const now = state.generatedAt;
  const [filter, setFilter] = useState('tutti');
  const [vxPattern, setVxPattern] = useState(1);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');

  async function run(action, ok) {
    try {
      await action();
      if (ok) notify({ text: ok });
    } catch (err) {
      notify({ text: err.message, error: true });
    }
  }

  const r = state.renderer;
  const v = state.vx400;
  const sup = state.supervisor;
  const events = state.events
    .filter((e) => filter === 'tutti' || (filter === 'avvisi' ? e.level !== 'info' : e.level === 'error'))
    .slice()
    .reverse();

  return html`<div class="tab tab-stato">
    <${Card} title="Opera">
      <${Rows} rows=${[
        ["Pagina dell'opera", r ? `${r.fps ?? '—'} fps, ultimo segnale ${ago(r.lastHeartbeat, now)}` : 'nessun segnale'],
        ['Scena', r?.scene ?? '—'],
        ['Errori di disegno', r?.frameErrors?.count ? `${r.frameErrors.count}: ${r.frameErrors.message}` : 'nessuno'],
      ]} />
    </${Card}>
    <${Card} title="VX400">
      ${v.enabled
        ? html`<${Rows} rows=${[
            ['Collegato', yes(v.connected)],
            ['Modello', v.model ?? '—'],
            ['Ultima risposta', ago(v.lastAck, now)],
            ['Ultimo errore', v.lastError ?? 'nessuno'],
            ['Tentativi falliti', String(v.failures ?? 0)],
            ['Ingresso HDMI', v.inputStatus ?? 'non letto'],
          ]} />`
        : html`<p class="muted">non configurato${v.error ? `: ${v.error}` : ''}</p>`}
    </${Card}>
    <${Card} title="Chrome">
      ${sup.enabled
        ? html`<${Rows} rows=${[
            ['In funzione', yes(sup.running)],
            ['Avviato', ago(sup.startedAt, now)],
            ['Ultimo segnale sano', ago(sup.lastHealthy, now)],
            ['Riavvii recenti', String(sup.restartsRecent)],
            ['Ultimo intervento', sup.lastAction ? `${sup.lastAction.reason} (${ago(sup.lastAction.at, now)})` : 'nessuno'],
            ['Ultimo riavvio del Mac', ago(sup.lastReboot, now)],
          ]} />`
        : html`<p class="muted">supervisore spento${sup.error ? `: ${sup.error}` : ''}</p>`}
    </${Card}>
    <${Card} title="Dati dei sensori">
      <ul class="sources">${state.sources.map((src) => html`<li>
        <strong>${src.name}</strong> ${src.ok === false ? 'errore' : 'ok'} · ultimo dato ${ago(src.lastSuccess, now)}
        ${src.lastError ? html`<br /><small class="muted">${src.lastError}</small>` : null}
      </li>`)}</ul>
    </${Card}>
    <${Card} title="Eventi">
      <select aria-label="Filtra gli eventi" onChange=${(e) => setFilter(e.target.value)}>
        <option value="tutti" selected=${filter === 'tutti'}>tutti</option>
        <option value="avvisi" selected=${filter === 'avvisi'}>avvisi ed errori</option>
        <option value="errori" selected=${filter === 'errori'}>solo errori</option>
      </select>
      <ol class="events">${events.map((e) => html`<li class=${e.level}><time>${clock(e.at, timezone)}</time> ${e.message}</li>`)}</ol>
    </${Card}>
    <${Card} title="Pattern di prova">
      <div class="row wrap">
        ${state.patterns.app.map((p) => html`<button onClick=${() => run(() => api.testPattern('app', p), `Pattern ${p}`)}>${p}</button>`)}
        <button class="ghost" onClick=${() => run(() => api.testPattern('app', null), 'Pattern tolto')}>Nessun pattern</button>
      </div>
      ${state.patterns.vx400
        ? html`<div class="row wrap">
            <input type="number" min="0" max="255" step="1" value=${vxPattern} aria-label="Numero del pattern del VX400"
              onInput=${(e) => setVxPattern(Number(e.target.value))} />
            <button onClick=${() => run(() => api.testPattern('vx400', vxPattern), `Pattern ${vxPattern} sul VX400`)}>Prova sul VX400</button>
            <button class="ghost" onClick=${() => run(() => api.testPattern('vx400', null), 'VX400 normale')}>VX400 normale</button>
          </div>`
        : null}
    </${Card}>
    <${Card} title="Account">
      <form class="password" onSubmit=${(e) => {
        e.preventDefault();
        run(async () => {
          await api.changePassword(current, next);
          setCurrent('');
          setNext('');
        }, 'Password cambiata: le altre sessioni sono state chiuse');
      }}>
        <input type="password" autocomplete="current-password" aria-label="Password attuale" placeholder="Password attuale"
          value=${current} onInput=${(e) => setCurrent(e.target.value)} />
        <input type="password" autocomplete="new-password" aria-label="Nuova password" placeholder="Nuova password (almeno 10 caratteri)"
          value=${next} onInput=${(e) => setNext(e.target.value)} />
        <button type="submit" disabled=${current === '' || next === ''}>Cambia password</button>
      </form>
      <button class="ghost" onClick=${() => run(async () => { await api.logout(); onLogout(); })}>Esci</button>
    </${Card}>
  </div>`;
}
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/panel-ui/stato.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add panel/tabs/stato.js test/panel-ui/stato.test.js
git commit -m "Pannello: scheda Stato (diagnostica, eventi filtrabili, pattern di prova, password, esci)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: Accesso, schede, avvisi; la pagina servita dal server

**Files:**
- Create: `panel/app.js`, `panel/main.js`, `panel/index.html`, `panel/style.css`
- Modify: `server/app.js`, `test/app-renderer.test.js`, `docs/installazione.md`
- Test: `test/panel-ui/app.test.js`, `test/app-pages.test.js`

**Interfaces:**
- Consumes: tutto quanto sopra.
- Produces: `App({ api = createApi(), connect = connectLive, location = globalThis.location })`; `Login({ auth, api, onLogin })`. Server: `GET /` e `GET /panel` → 302 a `/panel/`; `/panel/` servito da `panel/`; `/vendor/htm/` servito da `node_modules/htm/preact`.

- [ ] **Step 1: Scrivi i test che falliscono**

`test/panel-ui/app.test.js`:

```js
import { mount, html, settle, click, setValue, submit, button, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../panel/app.js';
import { makeState, fakeApi } from './fixtures.js';

function fakeConnect() {
  const c = { opened: [], closed: 0 };
  c.connect = (opts) => {
    c.opened.push(opts);
    return { close: () => { c.closed++; } };
  };
  return c;
}

const loc = { protocol: 'http:', host: '10.0.0.5:8080' };

function start(apiOverrides = {}) {
  const api = fakeApi({ auth: async () => ({ configured: true, loggedIn: true, lockedUntil: null }), state: async () => makeState(), ...apiOverrides });
  const live = fakeConnect();
  const root = mount(html`<${App} api=${api} connect=${live.connect} location=${loc} />`);
  return { root, api, live };
}

test('password non impostata: istruzioni', async () => {
  const { root } = start({ auth: async () => ({ configured: false, loggedIn: false, lockedUntil: null }) });
  await settle();
  assert.match(text(root), /npm run password/);
});

test('accesso: password sbagliata mostra l\'errore; giusta apre le schede e lo stato in diretta', async () => {
  let ok = false;
  const { root, api, live } = start({
    auth: async () => ({ configured: true, loggedIn: false, lockedUntil: null }),
    login: async () => { if (!ok) { const e = new Error('password sbagliata'); e.status = 401; throw e; } return { ok: true }; },
  });
  await settle();
  setValue(root.querySelector('#password'), 'sbagliata-sbagliata', 'input');
  submit(root.querySelector('form.login'));
  await settle();
  assert.match(text(root), /password sbagliata/);
  ok = true;
  setValue(root.querySelector('#password'), 'password-giusta', 'input');
  submit(root.querySelector('form.login'));
  await settle();
  assert.deepEqual(api.calls.filter((c) => c[0] === 'login').map((c) => c[1]), ['sbagliata-sbagliata', 'password-giusta']);
  assert.ok(button(root, 'Opera') && button(root, 'Scene') && button(root, 'Orari') && button(root, 'Stato'));
  assert.equal(live.opened[0].url, 'ws://10.0.0.5:8080/ws?role=panel');
  assert.match(text(root), /Accesa · 100%/);
});

test('schede, stato in diretta, collegamento perso, avvisi con azione', async () => {
  const { root, api, live } = start();
  await settle();
  click(button(root, 'Orari'));
  await settle();
  assert.match(text(root), /Oggi · Normale/);
  click(button(root, 'Opera'));
  live.opened[0].onState(makeState({ opera: { on: false, brightness: null, origin: 'manual-off', until: null, next: null, manual: { off: '2026-10-26T09:00:00.000Z' } } }));
  await settle();
  assert.match(text(root), /Opera spenta a mano dalle 10:00/);
  click(button(root, 'Riaccendi'));
  await settle();
  assert.deepEqual(api.calls.at(-1), ['operaOn']);
  live.opened[0].onStatus('offline');
  await settle();
  assert.match(text(root), /Collegamento al server perso, riprovo/);
  live.opened[0].onStatus('online');
  await settle();
  assert.doesNotMatch(text(root), /Collegamento al server perso/);
});

test('sessione chiusa: 1008 dal WebSocket o 401 da un\'azione riportano all\'accesso', async () => {
  const a = start();
  await settle();
  a.live.opened[0].onStatus('denied');
  await settle();
  assert.ok(a.root.querySelector('form.login'));
  assert.equal(a.live.closed, 1);
  const b = start({ sceneNext: async () => { const e = new Error('accesso richiesto'); e.status = 401; throw e; } });
  await settle();
  click(button(b.root, 'Prossima'));
  await settle();
  assert.ok(b.root.querySelector('form.login'));
});

test('messaggi: compaiono dopo un\'azione', async () => {
  const { root } = start();
  await settle();
  click(button(root, 'Prossima'));
  await settle();
  assert.equal(root.querySelector('.toast').textContent, 'Scena successiva');
});
```

`test/app-pages.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withPanelApp } from './helpers/panel-app.js';

test('pagine del pannello: / e /panel portano a /panel/; HTML con import map; Preact servito da node_modules', async () => {
  await withPanelApp({}, async ({ port }) => {
    for (const path of ['/', '/panel']) {
      const res = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual' });
      assert.equal(res.status, 302, path);
      assert.equal(res.headers.get('location'), '/panel/', path);
    }
    const page = await fetch(`http://127.0.0.1:${port}/panel/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    const body = await page.text();
    assert.match(body, /"#preact": "\/vendor\/htm\/standalone\.module\.js"/);
    assert.match(body, /<script type="module" src=".\/main.js">/);
    for (const path of ['/vendor/htm/standalone.module.js', '/panel/main.js', '/panel/app.js', '/panel/tabs/orari.js', '/panel/style.css']) {
      const res = await fetch(`http://127.0.0.1:${port}${path}`);
      assert.equal(res.status, 200, path);
    }
    assert.equal((await fetch(`http://127.0.0.1:${port}/panel/../config/metrics.json`)).status, 404);
  });
});
```

In `test/app-renderer.test.js`, nel test `'serve renderer, codice condiviso e p5; mai la cartella config'`, sostituisci `assert.equal(home.headers.get('location'), '/renderer/');` con `assert.equal(home.headers.get('location'), '/panel/');`.

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/panel-ui/app.test.js test/app-pages.test.js test/app-renderer.test.js`
Expected: FAIL (`panel/app.js` mancante; `/` porta ancora a `/renderer/`; `/panel/` 404).

- [ ] **Step 3: Implementa**

`panel/app.js`:

```js
import { html, useState, useEffect, useRef, useMemo } from '#preact';
import { createApi, guarded } from './api.js';
import { connectLive, liveUrl } from './live.js';
import { alerts } from './format.js';
import { OperaTab } from './tabs/opera.js';
import { SceneTab } from './tabs/scene.js';
import { OrariTab } from './tabs/orari.js';
import { StatoTab } from './tabs/stato.js';

const TABS = [['opera', 'Opera', OperaTab], ['scene', 'Scene', SceneTab], ['orari', 'Orari', OrariTab], ['stato', 'Stato', StatoTab]];
const TOAST_MS = 4000;

export function Login({ auth, api, onLogin }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState(auth.error ?? null);
  const [busy, setBusy] = useState(false);
  if (!auth.configured) {
    return html`<div class="login card">
      <h1>Pannello della scultura</h1>
      <p>La password del pannello non è ancora impostata.</p>
      <p>Sul Mac mini, nella cartella del progetto, esegui <code>npm run password</code>, poi ricarica questa pagina.</p>
    </div>`;
  }
  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.login(password);
      setPassword('');
      onLogin();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return html`<form class="login card" onSubmit=${submit}>
    <h1>Pannello della scultura</h1>
    ${auth.lockedUntil ? html`<p class="alert warn">Troppi tentativi sbagliati: riprova tra qualche minuto.</p>` : null}
    <label for="password">Password</label>
    <input id="password" type="password" autocomplete="current-password" value=${password} onInput=${(e) => setPassword(e.target.value)} />
    ${error ? html`<p class="alert danger" role="alert">${error}</p>` : null}
    <button class="primary big" type="submit" disabled=${busy || password === ''}>Entra</button>
  </form>`;
}

function Alerts({ state, api, notify }) {
  const act = (action, ok) => action().then(() => notify({ text: ok }), (err) => notify({ text: err.message, error: true }));
  return alerts(state, state.schedule.config.timezone).map((a) => html`<div class=${`alert ${a.level}`} role="status">
    <span>${a.text}</span>
    ${a.kind === 'off' ? html`<button class="ok" onClick=${() => act(api.operaOn, 'Opera riaccesa')}>Riaccendi</button>` : null}
    ${a.kind === 'trial' ? html`<button class="ghost" onClick=${() => act(api.trialEnd, 'Prova annullata')}>Annulla la prova</button>` : null}
  </div>`);
}

// Il pannello: accesso, quattro schede, avvisi sempre visibili, stato in diretta (spec del pannello §6).
export function App({ api: rawApi = createApi(), connect = connectLive, location = globalThis.location }) {
  const [auth, setAuth] = useState(null);
  const [state, setState] = useState(null);
  const [link, setLink] = useState('online');
  const [tab, setTab] = useState('opera');
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);

  const loggedOut = () => {
    setState(null);
    setAuth((a) => ({ configured: true, lockedUntil: null, ...a, loggedIn: false, error: null }));
  };
  const api = useMemo(() => guarded(rawApi, loggedOut), [rawApi]);
  const notify = (t) => {
    setToast(t);
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), TOAST_MS);
  };

  useEffect(() => {
    rawApi.auth().then(setAuth, (err) => setAuth({ configured: true, loggedIn: false, lockedUntil: null, error: err.message }));
    return () => clearTimeout(toastTimer.current);
  }, [rawApi]);

  useEffect(() => {
    if (!auth?.loggedIn) return undefined;
    api.state().then(setState, () => {});
    const live = connect({
      url: liveUrl(location),
      onState: setState,
      onStatus: (status) => (status === 'denied' ? loggedOut() : setLink(status)),
    });
    return () => live.close();
  }, [auth?.loggedIn]);

  if (auth === null) return html`<p class="loading">Caricamento…</p>`;
  if (!auth.loggedIn) return html`<${Login} auth=${auth} api=${rawApi} onLogin=${() => setAuth({ ...auth, loggedIn: true, lockedUntil: null })} />`;
  const Tab = TABS.find(([id]) => id === tab)[2];
  return html`<div class="shell">
    <nav class="tabs" aria-label="Sezioni">
      ${TABS.map(([id, label]) => html`<button aria-current=${id === tab ? 'page' : null} onClick=${() => setTab(id)}>${label}</button>`)}
    </nav>
    <main>
      ${link === 'offline' ? html`<div class="alert warn" role="status">Collegamento al server perso, riprovo…</div>` : null}
      ${state ? html`<${Alerts} state=${state} api=${api} notify=${notify} />` : null}
      ${state
        ? html`<${Tab} state=${state} api=${api} notify=${notify} onLogout=${loggedOut} />`
        : html`<p class="loading">Caricamento…</p>`}
    </main>
    ${toast ? html`<div class=${`toast${toast.error ? ' error' : ''}`} role="status">${toast.text}</div>` : null}
  </div>`;
}
```

`panel/main.js`:

```js
import { html, render } from '#preact';
import { App } from './app.js';

render(html`<${App} />`, document.getElementById('app'));
```

`panel/index.html`:

```html
<!doctype html>
<html lang="it">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#0e0f12" />
  <title>Scultura · Pannello</title>
  <link rel="stylesheet" href="./style.css" />
  <script type="importmap">{ "imports": { "#preact": "/vendor/htm/standalone.module.js" } }</script>
</head>
<body>
  <div id="app"><p class="loading">Caricamento…</p></div>
  <script type="module" src="./main.js"></script>
</body>
</html>
```

`panel/style.css`:

```css
/* Pannello della scultura: scuro, tecnico, comodo al tocco. */
:root {
  --bg: #0e0f12; --card: #1a1c21; --line: #2a2c31; --text: #e8e8ea; --muted: #9a9ca3;
  --danger: #d9483b; --ok: #2fa36b; --warn: #c9932a; --accent: #f5c542; --link: #7aa2ff;
  color-scheme: dark;
}
* { box-sizing: border-box; }
html, body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.4 system-ui, -apple-system, sans-serif; }
button, input, select { font: inherit; color: inherit; }
button {
  min-height: 44px; padding: 0 14px; border: 0; border-radius: 10px; background: #2a2d34; cursor: pointer;
}
button:disabled { opacity: 0.4; cursor: default; }
button.primary { background: var(--link); color: #0b0c0f; font-weight: 600; }
button.danger { background: var(--danger); color: #fff; font-weight: 600; }
button.ok { background: var(--ok); color: #fff; font-weight: 600; }
button.ghost { background: transparent; border: 1px solid var(--line); }
button.ghost.danger { color: var(--danger); border-color: var(--danger); background: transparent; }
button.big { width: 100%; min-height: 56px; font-size: 1.1rem; }
button.link { background: transparent; color: var(--link); padding: 0; text-align: left; }
input, select { min-height: 44px; padding: 0 10px; border: 1px solid var(--line); border-radius: 10px; background: #111317; }
input[type="range"] { width: 100%; padding: 0; border: 0; background: transparent; accent-color: var(--accent); }
input[type="color"] { width: 64px; padding: 2px; }
code { background: #111317; padding: 2px 6px; border-radius: 6px; }
h1 { font-size: 1.3rem; margin: 0 0 12px; }
h2 { font-size: 1rem; margin: 0 0 10px; color: var(--muted); font-weight: 600; }

.loading { padding: 24px; text-align: center; color: var(--muted); }
.muted { color: var(--muted); }
.row { display: flex; gap: 8px; align-items: center; }
.row.between { justify-content: space-between; }
.row.wrap { flex-wrap: wrap; margin-top: 8px; }
.grow { flex: 1; }
.card { background: var(--card); border-radius: 14px; padding: 14px; margin: 0 0 12px; }

.shell { min-height: 100vh; }
main { padding: 12px 12px 140px; max-width: 1100px; margin: 0 auto; }
.tabs {
  position: fixed; bottom: 0; left: 0; right: 0; display: flex; background: #15171b; border-top: 1px solid var(--line);
  padding-bottom: env(safe-area-inset-bottom); z-index: 10;
}
.tabs button { flex: 1; background: transparent; border-radius: 0; min-height: 56px; color: var(--muted); }
.tabs button[aria-current="page"] { color: var(--text); box-shadow: inset 0 3px 0 var(--link); }

.alert { display: flex; gap: 10px; align-items: center; justify-content: space-between; border-radius: 10px; padding: 10px 12px; margin: 0 0 10px; }
.alert.danger { background: #3a1714; border: 1px solid var(--danger); }
.alert.warn { background: #33280f; border: 1px solid var(--warn); }
.toast {
  position: fixed; left: 50%; transform: translateX(-50%); bottom: 76px; background: #2b2e36; padding: 10px 16px;
  border-radius: 10px; z-index: 20; max-width: 90vw;
}
.toast.error { background: var(--danger); }

.preview img { width: 100%; max-height: 50vh; object-fit: contain; background: #000; border-radius: 12px; display: block; }
.preview p { padding: 40px 0; text-align: center; background: #000; border-radius: 12px; }
.sentence { font-size: 1.15rem; font-weight: 600; margin: 12px 0; }
.confirm { background: #2a1513; border: 1px solid var(--danger); border-radius: 12px; padding: 12px; }
.confirm .row button { flex: 1; }

.playlist { list-style: none; padding: 0; margin: 0 0 10px; }
.playlist li { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--line); }
.playlist li.off .name { opacity: 0.5; text-decoration: line-through; }
.playlist .name { flex: 1 1 100%; font-weight: 600; }
.playlist .minutes input { width: 72px; margin-left: 6px; }
.playlist .order { margin-left: auto; display: flex; gap: 4px; }
.toggle { display: inline-flex; gap: 6px; align-items: center; min-height: 44px; }
.toggle input { width: 22px; height: 22px; min-height: 0; accent-color: var(--ok); }
.param { margin: 10px 0; }
.param label { display: block; margin-bottom: 4px; }
.param output { min-width: 64px; text-align: right; }
.savebar {
  position: fixed; left: 0; right: 0; bottom: 56px; display: flex; gap: 8px; align-items: center; padding: 10px 12px;
  background: #22252c; border-top: 1px solid var(--line); z-index: 15;
}
.savebar span { flex: 1; color: var(--accent); }

.bar { display: flex; height: 18px; border-radius: 5px; overflow: hidden; margin: 8px 0 2px; }
.bar span { background: var(--accent); }
.bar span.off { background: #333; }
.ticks { display: flex; justify-content: space-between; font-size: 0.7rem; color: var(--muted); }
.segmented { display: flex; gap: 6px; margin: 0 0 12px; }
.segmented button { flex: 1; }
.segmented button[aria-pressed="true"] { background: var(--link); color: #0b0c0f; }
.cal { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; margin-top: 8px; }
.cal-head { text-align: center; font-size: 0.75rem; color: var(--muted); }
.cal-day { min-height: 44px; padding: 0; background: #111317; box-shadow: inset 0 -4px 0 var(--program); }
.cal-day.today { outline: 2px solid var(--text); }
.cal-day.special { font-weight: 700; }
.legend { display: flex; flex-wrap: wrap; gap: 10px; font-size: 0.85rem; }
.legend i, .programs i { display: inline-block; width: 12px; height: 12px; border-radius: 3px; margin-right: 4px; vertical-align: middle; }
.sheet {
  position: fixed; left: 0; right: 0; bottom: 56px; background: #23262d; border-radius: 16px 16px 0 0; padding: 16px;
  z-index: 16; box-shadow: 0 -10px 30px #0008;
}
.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
.chip { box-shadow: inset 0 -3px 0 var(--program, transparent); }
.chip[aria-pressed="true"] { background: var(--link); color: #0b0c0f; }
.programs, .changes, .sources, .events { list-style: none; padding: 0; margin: 0 0 10px; }
.programs li, .changes li { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--line); }
.changes input[type="number"] { width: 80px; }
.rows { display: grid; grid-template-columns: max-content 1fr; gap: 6px 12px; margin: 0; }
.rows dt { color: var(--muted); }
.rows dd { margin: 0; }
.events li { padding: 6px 0; border-bottom: 1px solid var(--line); font-size: 0.9rem; }
.events li.warn { color: #f0c36b; }
.events li.error { color: #ff8a7d; }
.events time { color: var(--muted); margin-right: 6px; }
.password { display: grid; gap: 8px; margin-bottom: 10px; }
.login { max-width: 420px; margin: 10vh auto; display: grid; gap: 10px; }

@media (min-width: 900px) {
  .shell { display: grid; grid-template-columns: 200px 1fr; }
  .tabs { position: sticky; top: 0; height: 100vh; flex-direction: column; border-top: 0; border-right: 1px solid var(--line); }
  .tabs button { flex: 0 0 auto; text-align: left; padding-left: 24px; }
  .tabs button[aria-current="page"] { box-shadow: inset 4px 0 0 var(--link); }
  main { padding: 20px 24px 100px; }
  .tab-opera { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; align-items: start; }
  .savebar, .sheet { left: 200px; bottom: 0; }
  .toast { bottom: 24px; }
}
```

In `server/app.js`:

1. In `mounts` aggiungi:

```js
    '/panel/': join(rootDir, 'panel'),
    '/vendor/htm/': join(rootDir, 'node_modules', 'htm', 'preact'),
```

2. Sostituisci il blocco del reindirizzamento:

```js
    if (req.method === 'GET' && pathname === '/') {
      res.writeHead(302, { location: '/renderer/' });
      return res.end();
    }
```

con:

```js
    // La pagina principale è il pannello; l'opera si apre su /renderer/ (lo fa il supervisore).
    if (req.method === 'GET' && (pathname === '/' || pathname === '/panel')) {
      res.writeHead(302, { location: '/panel/' });
      return res.end();
    }
```

In `docs/installazione.md`, sezione 8, aggiungi dopo la riga di `/api/panel/auth`:

```markdown
- Dal telefono o dal PC nella rete dell'Accademia apri `http://<indirizzo-del-mac-mini>:8080/`: compare il pannello. Entra con la password e controlla che la scheda Opera mostri l'anteprima e la frase dello stato.
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/panel-ui/app.test.js test/app-pages.test.js test/app-renderer.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add panel/app.js panel/main.js panel/index.html panel/style.css server/app.js test/panel-ui/app.test.js test/app-pages.test.js test/app-renderer.test.js docs/installazione.md
git commit -m "Pannello: accesso, quattro schede, avvisi e stato in diretta; pagina servita su /panel/

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: Verifica d'insieme nel browser (coordinatore, dopo il commit)**

Con `npm run vx400:fake` e `npm run dev:soak` (Chrome dell'opera con profilo dedicato). Se `config/admin.json` non c'è, crealo con `npm run password` e una password di prova, e cancellalo alla fine; se c'è, chiedi la password all'utente. Apri `http://127.0.0.1:8099/` in un browser (Playwright o a mano) a **390×844** (telefono) e a **1280×800** (PC):

1. Accesso con password sbagliata (messaggio) e giusta.
2. Opera: anteprima che si aggiorna, frase dello stato; "Spegni l'opera" → conferma → l'opera va al buio, avviso rosso in cima a tutte le schede con "Riaccendi"; luminosità a 60% → frase "a mano"; "Torna agli orari"; "Prossima"; "Scegli…".
3. Scene: tocco su Orbita → la scena cambia sull'opera, cursore della velocità → cambia dal vivo; "Annulla la prova"; riordino con le frecce, "Salva" → `data/dev/playlist.json` aggiornato.
4. Orari: giornata di oggi con alba e tramonto; calendario → un sabato su un nuovo programma → Salva → `data/dev/schedule.json`; tornare come prima.
5. Stato: dati, eventi filtrabili, pattern `columns` e "Nessun pattern".
6. Fermare il server: "Collegamento al server perso, riprovo…"; riavviarlo: l'avviso sparisce da solo.
7. Su PC il menu è a sinistra e la scheda Opera è su due colonne; su telefono le schede sono in basso e nulla esce dallo schermo.
8. Alla fine: logout, server fermi, `config/admin.json` di prova cancellato, `data/dev/playlist.json` e `data/dev/schedule.json` di prova cancellati se creati dalla prova, `git status` pulito.

---

## Rimandato

- Trascinamento delle voci della playlist (oggi frecce ↑ ↓).
- Esposizione da fuori (tunnel, HTTPS, `secureCookies`): note nel piano 5a.
- Decidere se `/renderer/`, `/scenes/`, `/shared/` restano pubblici quando il pannello sarà esposto.

## Note di esecuzione (2026-10-26)

Eseguito con subagent-driven-development sul ramo `piano-5b-interfaccia`, commit f9a7d12..1a2c2c2, 446 test (interfaccia provata in Node con jsdom). Nessun `config/admin.json` lasciato sul disco: le prove nel browser hanno usato una password di prova cancellata alla fine.

**Verifica nel browser** (Playwright, 390×844 e 1280×800, `npm run vx400:fake` + `npm run dev:soak`): accesso con password sbagliata e giusta; Opera con anteprima dal vivo, frase dello stato, "Spegni l'opera" con conferma → anteprima nera, avviso rosso con "Riaccendi"; Scene: prova dal vivo su Orbita (la velocità cambia sull'opera), "Salva nella playlist" → `data/dev/playlist.json`; Orari: barra delle 24 ore, calendario, nuovo programma assegnato a un sabato → `data/dev/schedule.json`; Stato: pattern di prova; PC con menu a sinistra e Opera su due colonne. Dopo le correzioni finali: `/api/panel/auth` chiesto una volta sola, messaggi che spariscono, server fermo → "Collegamento al server perso", server di nuovo su → l'avviso sparisce.

**Decisioni prese durante l'esecuzione**
- Test: il DOM finto simula `requestAnimationFrame` (Preact rimanda gli effetti a quella funzione).
- Diversi componenti leggono i valori appena digitati da un `ref`, non dallo stato del render: più eventi senza un nuovo disegno in mezzo non perdono modifiche (playlist, calendario, nome del programma, password).
- Scene: durante una prova la playlist è bloccata ("Chiudi la prova per modificare la playlist."); se il salvataggio fallisce i parametri restano nella bozza; il riquadro della prova si porta in vista.
- Orari: l'editor di un programma che non esiste più torna all'elenco; le modifiche fatte durante un salvataggio non si perdono; ora vuota ignorata, scarto arrotondato.
- Stato: numero del pattern del VX400 controllato (0–255) prima di mandarlo; sorgente mai interrogata "in attesa"; password ed Esci non si mandano due volte.
- App: l'accesso si chiede una volta sola (prima la pagina lo richiedeva di continuo); le quattro schede restano montate, così cambiando scheda le bozze non si perdono; avviso "Sull'opera c'è un'immagine di prova" con "Togli"; messaggi con la maiuscola; barre fisse e messaggi rispettano le aree sicure dell'iPhone.
- Cursori dei parametri senza passo dichiarato: passo "tondo" (es. 0,01) invece di valori come 2,507.

**Minori rimasti** (nessuno blocca): trascinamento delle voci della playlist (oggi frecce); aree sicure in orizzontale; errori del server a volte tecnici nei messaggi delle schede Scene e Orari; la barra delle 24 ore prima del primo cambio usa l'ultimo cambio dello stesso programma (il server usa quello del giorno prima); conferma senza gestione del focus; la scheda Opera nascosta continua a scaricare l'anteprima; un test che controlli `hidden` sulle schede inattive.
