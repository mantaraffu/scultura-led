# Piano 5a — Motore del pannello: implementazione

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tutto ciò che serve al pannello, senza interfaccia: orari a programmi con calendario, interruttore "Opera spenta" e luminosità a mano che sopravvivono ai riavvii, parametri delle scene dichiarati e validati, catalogo delle scene, playlist con salta/scegli/prova dal vivo, renderer riconosciuto da un codice, accesso con password e sessioni, API del pannello e WebSocket con lo stato in diretta.

**Architecture:** Moduli piccoli con dipendenze iniettate, come nei piani precedenti: `server/scheduler/schedule.js` (programmi, funzioni pure), `server/manual.js` (stato manuale su file), `server/opera.js` (precedenza e applicazione al display, sostituisce `scheduler/day.js`), `shared/params.js` (parametri delle scene, usato da renderer e server), `server/panel/auth.js` (password, sessioni, blocco) e `server/panel/routes.js` (HTTP del pannello: accesso, origine, corpo JSON, smistamento verso le azioni). `server/app.js` collega tutto e definisce le azioni. Il renderer manda al server il catalogo delle scene; il server non esegue mai il codice delle scene.

**Tech Stack:** Node.js ≥ 24, `ws`, `suncalc`, `node:crypto` (scrypt, numeri casuali), `node:test`. Nessuna dipendenza nuova.

**Spec:** `docs/superpowers/specs/2026-10-25-pannello-design.md` (§2–§5, §7 parte 5a), che estende `docs/superpowers/specs/2026-10-22-scultura-led-design.md` §7. Requisiti dalle note di esecuzione del piano 4: token del renderer, stato del supervisore nel pannello.

## Global Constraints

- Node.js ≥ 24, moduli ES, test con `node:test` (`npm test`). Nessuna dipendenza nuova.
- Commenti e messaggi in italiano, brevi. Stile del codice esistente (punto e virgola, apici singoli, 2 spazi).
- `config/widata.json` non va mai letto, stampato né creato; `npm start` non va lanciato (contatta WiData). Le prove usano `npm run dev`.
- Nei test niente Chrome vero, niente `shutdown`, `launchctl`, `sudo`; nessun VX400 vero (si usa il finto VX400).
- Orari nel fuso `Europe/Rome`, coordinate di Sassari 40,7259 N 8,5557 E.
- Programma predefinito "Normale" **senza spegnimento**: 07:00 → 100%, tramonto → 40%, 23:00 → 25%.
- Precedenza: opera spenta a mano → luminosità a mano (fino al prossimo cambio previsto) → programma del giorno.
- Password: scrypt, minimo 10 caratteri, in `config/admin.json` (mai in git). Sessione: cookie `HttpOnly`, `SameSite=Strict`, 30 giorni, rinnovo all'uso; in `data/sessions.json` solo l'impronta SHA-256. Blocco di 5 minuti per tutti dopo 5 accessi sbagliati. `Secure` solo con `secureCookies: true` in `config/panel.json`.
- Richieste che modificano (`POST`, `PUT`) e WebSocket del pannello: `Origin` uguale all'host del server (`http://` o `https://`).
- Prova dal vivo: scade dopo 5 minuti senza modifiche o alla chiusura del pannello che l'ha avviata.
- Commit in italiano come i precedenti, ultima riga dopo una riga vuota: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Piani successivi

| Piano | Contenuto | Dipende da |
|---|---|---|
| 5a (questo) | Motore del pannello: orari a programmi, stato manuale, parametri e catalogo delle scene, prova dal vivo, accesso, API, WebSocket | 4 |
| 5b | Interfaccia del pannello (Preact + htm, quattro schede, stile scuro) | 5a |
| 6 | Kit online per creare scene, materiale didattico, prime scene, `docs/collaudo.md` (spec `2026-10-25-kit-scene-design.md`) | 5a |

## Decisioni di questo piano (rispetto alla spec)

- `scheduler/day.js` sparisce: lo sostituisce `server/opera.js`, che conosce sia gli orari sia lo stato manuale. `/api/status.schedule` diventa lo stato dell'opera (`on`, `brightness`, `origin`, `program`, `from`, `until`, `next`, `manual`, `since`) più `error`.
- `npm run cmd -- blackout on|off` è l'interruttore "Opera spenta"; `brightness` è la luminosità a mano. I comandi forzano sempre l'applicazione (riallineano VX400 e renderer anche se lo stato è lo stesso).
- La luminosità a mano scade al **primo cambio previsto** dopo il comando (anche se quel cambio porta la stessa luminosità); "fino a quando" e "poi" mostrati dall'API usano invece il prossimo cambio che modifica davvero lo stato.
- Un programma entra in vigore con il suo primo cambio del giorno; prima vale l'ultimo cambio del giorno precedente (anche se di un altro programma).
- Parametri delle scene: oltre ai tipi della spec (`number`, `color`, `boolean`, `choice`) c'è `text`, solo dedotto (default stringa senza `options` né formato colore), per compatibilità con il formato attuale.
- Tutte le azioni del pannello vogliono un corpo JSON (anche `{}`): un form di un altro sito non può mandare `application/json`, una difesa in più oltre a `Origin` e `SameSite`.
- `/api/data`, `/api/status`, `/api/scenes`, `/api/thumbnail` e il WebSocket in lettura: solo da questo computer o con la sessione del pannello (oggi sono aperti a tutta la rete).
- Pattern del VX400: intero 0–255 (`null` torna alla modalità voluta); il significato dei numeri si verifica al collaudo. Il driver riapplica la modalità ogni 5 minuti, quindi un pattern del VX400 dura al massimo 5 minuti.
- `npm run password` non chiude le sessioni aperte (serve se la password è dimenticata); il cambio dal pannello sì.

## File di questo piano

| File | Responsabilità |
|---|---|
| `server/scheduler/schedule.js` | Programmi, calendario, stato a un istante, prossimi cambi, vista della giornata (riscritto) |
| `server/files.js` | `writeJsonAtomic` |
| `server/manual.js` | Stato manuale su `data/manual.json` |
| `server/opera.js` | Precedenza, applicazione al display, stato per l'API (sostituisce `scheduler/day.js`) |
| `shared/params.js` | Dichiarazione e validazione dei parametri delle scene |
| `renderer/catalog.js`, `server/catalog.js` | Catalogo delle scene (renderer → server) |
| `server/scheduler/playlist.js` | Voci attivabili, salta, scegli, prova, nuova configurazione |
| `server/supervisor/supervisor.js` | Codice del renderer a ogni avvio di Chrome |
| `server/panel/auth.js` | Password, sessioni, blocco dei tentativi |
| `server/tools/password.js` | `npm run password` |
| `server/http.js` | `HttpError`, `readBody`, `readJson`, `sendJson` |
| `server/panel/routes.js` | HTTP del pannello: accesso, origine, smistamento delle azioni |
| `server/hub.js` | Catalogo dal renderer, lettori ammessi, client del pannello |
| `server/app.js` | Collegamenti, stato del pannello, azioni |
| `renderer/main.js`, `renderer/context.js` | Catalogo, codice nell'indirizzo, parametri condivisi |
| `config/schedule.json` | Nuovo formato, programma "Normale" senza spegnimento |
| `test/helpers/panel-app.js` | App di prova con password e richieste con Origin e cookie |

---

### Task 1: Orari a programmi e calendario

**Files:**
- Modify: `server/scheduler/schedule.js` (riscritto), `config/schedule.json`, `test/config.test.js`, `test/scheduler/day.test.js`, `test/app-schedule.test.js`
- Test: `test/scheduler/schedule.test.js` (riscritto)

**Interfaces:**
- Produces: `DEFAULT_SCHEDULE`; `WEEKDAYS`; `resolveSchedule(raw = {})` → `{ timezone, latitude, longitude, programs: { nome: [cambio] }, default, weekdays: { mon…sun: nome }, dates: { 'AAAA-MM-GG': nome }, restartChromeAt }` (accetta anche il formato con `bands`, che diventa il programma "Normale"); `clockMinutes(text)`; `localParts(ms, tz)` → `{ date, minutes }`; `addDays(date, n)`; `weekdayOf(date)`; `localToMs(date, minutes, tz)`; `programFor(schedule, date)` → nome; `changeStarts(schedule, changes, date)` → minuti o `null`; `stateAt(schedule, ms)` → `{ program, change, from, brightness, blackout }` (`brightness` `null` se spenta; senza cambi validi `{ program: null, change: null, from: null, brightness: 1, blackout: false }`); `upcoming(schedule, ms, days = 2)` → `[{ at, program, change, from, brightness, blackout }]` ordinati, `at` > `ms`; `nextDifferent(schedule, ms)` → `{ at, program, change, from, brightness, blackout } | null` (primo cambio che modifica luminosità o spegnimento); `dayView(schedule, ms)` → `{ date, program, changes: [{ from, brightness?, blackout?, at: ISO | null }], sunrise: ISO | null, sunset: ISO | null }`; `pruneDates(schedule, today, keepDays = 7)` → copia senza le date più vecchie di `keepDays`.

- [ ] **Step 1: Scrivi i test che falliscono** — sostituisci tutto `test/scheduler/schedule.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveSchedule, stateAt, changeStarts, localParts, clockMinutes, DEFAULT_SCHEDULE,
  programFor, upcoming, nextDifferent, dayView, pruneDates, localToMs, addDays,
} from '../../server/scheduler/schedule.js';

const NORMALE = [
  { from: '07:00', brightness: 1 },
  { from: 'sunset', brightness: 0.4 },
  { from: '23:00', brightness: 0.25 },
  { from: '01:00', blackout: true },
];
const sched = resolveSchedule({ programs: { Normale: NORMALE }, default: 'Normale' });
const at = (iso, s = sched) => stateAt(s, Date.parse(iso));

test('inverno (UTC+1): giorno, tramonto, sera, passaggio della mezzanotte, spenta, mattino', () => {
  assert.equal(at('2026-12-21T11:00:00Z').brightness, 1); // 12:00
  assert.equal(at('2026-12-21T17:00:00Z').brightness, 0.4); // 18:00, dopo il tramonto
  assert.equal(at('2026-12-21T22:30:00Z').brightness, 0.25); // 23:30
  assert.equal(at('2026-12-21T23:30:00Z').brightness, 0.25); // 00:30 del 22: cambio delle 23 del giorno prima
  assert.deepEqual(at('2026-12-22T02:00:00Z'), { program: 'Normale', change: 3, from: '01:00', brightness: null, blackout: true });
  assert.deepEqual(at('2026-12-22T06:30:00Z'), { program: 'Normale', change: 0, from: '07:00', brightness: 1, blackout: false });
});

test('estate (UTC+2): alle 20:00 è ancora giorno, alle 21:45 è dopo il tramonto', () => {
  assert.equal(at('2026-06-21T18:00:00Z').brightness, 1);
  assert.equal(at('2026-06-21T19:45:00Z').brightness, 0.4);
});

test('giorno del cambio d\'ora (25/10/2026): le ore sono quelle di Roma', () => {
  assert.equal(at('2026-10-25T05:30:00Z').blackout, true); // 06:30 ora solare
  assert.equal(at('2026-10-25T06:30:00Z').brightness, 1); // 07:30 ora solare
});

test('tramonto a Sassari: circa 17:00 a dicembre, circa 21:00 a giugno; scarti in minuti', () => {
  const winter = changeStarts(sched, sched.programs.Normale, '2026-12-21')[1];
  const summer = changeStarts(sched, sched.programs.Normale, '2026-06-21')[1];
  assert.ok(winter >= 16 * 60 + 30 && winter <= 17 * 60 + 30, `inverno ${winter}`);
  assert.ok(summer >= 20 * 60 + 30 && summer <= 21 * 60 + 30, `estate ${summer}`);
  const offset = resolveSchedule({
    programs: {
      P: [
        { from: 'sunset', brightness: 1 }, { from: 'sunset+30', brightness: 0.5 },
        { from: 'sunrise', brightness: 0.7 }, { from: 'sunrise-15', brightness: 0.6 },
      ],
    },
    default: 'P',
  });
  const [s, s30, r, r15] = changeStarts(offset, offset.programs.P, '2026-06-21');
  assert.equal(s30 - s, 30);
  assert.equal(r - r15, 15);
});

test('a pari ora vince il cambio che viene dopo nel programma', () => {
  const s = resolveSchedule({ timezone: 'UTC', programs: { P: [{ from: '10:00', brightness: 0.1 }, { from: '10:00', brightness: 0.9 }] }, default: 'P' });
  assert.equal(stateAt(s, Date.parse('2026-01-01T11:00:00Z')).brightness, 0.9);
});

test('programma del giorno: prima la data, poi il giorno della settimana, poi il predefinito', () => {
  const s = resolveSchedule({
    timezone: 'UTC',
    programs: {
      Normale: [{ from: '00:00', brightness: 1 }],
      Weekend: [{ from: '00:00', brightness: 0.5 }],
      Evento: [{ from: '20:00', brightness: 0.8 }],
    },
    default: 'Normale',
    weekdays: { sat: 'Weekend', sun: 'Weekend' },
    dates: { '2026-10-31': 'Evento' },
  });
  assert.equal(programFor(s, '2026-10-28'), 'Normale'); // mercoledì
  assert.equal(programFor(s, '2026-10-25'), 'Weekend'); // domenica
  assert.equal(programFor(s, '2026-10-31'), 'Evento'); // sabato, ma la data vince
  // 31/10 alle 10: Evento non è ancora iniziato, continua l'ultimo cambio di venerdì 30 (Normale).
  assert.deepEqual(at('2026-10-31T10:00:00Z', s), { program: 'Normale', change: 0, from: '00:00', brightness: 1, blackout: false });
  assert.equal(at('2026-10-31T21:00:00Z', s).program, 'Evento');
  assert.equal(at('2026-11-01T00:30:00Z', s).program, 'Weekend'); // domenica: Weekend dalle 00:00
});

test('un evento continua dopo la mezzanotte fino al primo cambio del giorno dopo', () => {
  const s = resolveSchedule({
    timezone: 'UTC',
    programs: { Normale: [{ from: '07:00', brightness: 0.5 }, { from: '01:00', blackout: true }], Evento: [{ from: '22:00', brightness: 1 }] },
    default: 'Normale',
    dates: { '2026-12-31': 'Evento' },
  });
  assert.equal(at('2027-01-01T00:30:00Z', s).brightness, 1);
  assert.equal(at('2027-01-01T00:30:00Z', s).program, 'Evento');
  assert.equal(at('2027-01-01T01:30:00Z', s).blackout, true);
});

test('formato del piano 4 (bands): diventa il programma "Normale"', () => {
  const s = resolveSchedule({ timezone: 'UTC', bands: [{ from: '00:00', brightness: 0.5 }] });
  assert.deepEqual(s.programs, { Normale: [{ from: '00:00', brightness: 0.5 }] });
  assert.equal(s.default, 'Normale');
  assert.equal('bands' in s, false);
});

test('localToMs: inverso di localParts, anche con l\'ora legale; addDays', () => {
  assert.equal(localToMs('2026-12-21', 7 * 60, 'Europe/Rome'), Date.parse('2026-12-21T06:00:00Z'));
  assert.equal(localToMs('2026-06-21', 7 * 60, 'Europe/Rome'), Date.parse('2026-06-21T05:00:00Z'));
  assert.equal(localToMs('2026-10-25', 7 * 60, 'Europe/Rome'), Date.parse('2026-10-25T06:00:00Z'));
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
});

test('upcoming e nextDifferent: prossimi cambi e prossimo cambio di stato', () => {
  const s = resolveSchedule({
    timezone: 'UTC',
    programs: { N: [{ from: '08:00', brightness: 1 }, { from: '12:00', brightness: 1 }, { from: '20:00', brightness: 0.3 }] },
    default: 'N',
  });
  const t = Date.parse('2026-01-01T10:00:00Z');
  const list = upcoming(s, t);
  assert.equal(list[0].at, Date.parse('2026-01-01T12:00:00Z'));
  assert.equal(list[1].at, Date.parse('2026-01-01T20:00:00Z'));
  assert.equal(list[2].at, Date.parse('2026-01-02T08:00:00Z'));
  const n = nextDifferent(s, t);
  assert.equal(n.at, Date.parse('2026-01-01T20:00:00Z'));
  assert.equal(n.brightness, 0.3);
  assert.equal(nextDifferent(resolveSchedule({ timezone: 'UTC' }), t), null); // sempre al 100%
});

test('dayView: programma di oggi con i cambi in ore effettive, alba e tramonto', () => {
  const v = dayView(sched, Date.parse('2026-12-21T11:00:00Z'));
  assert.equal(v.date, '2026-12-21');
  assert.equal(v.program, 'Normale');
  assert.deepEqual(v.changes.map((c) => c.from), ['01:00', '07:00', 'sunset', '23:00']);
  assert.equal(v.changes[1].at, '2026-12-21T06:00:00.000Z');
  assert.ok(Date.parse(v.sunset) > Date.parse('2026-12-21T15:30:00Z') && Date.parse(v.sunset) < Date.parse('2026-12-21T16:30:00Z'), v.sunset);
  assert.ok(Date.parse(v.sunrise) < Date.parse(v.sunset));
});

test('pruneDates: toglie le date più vecchie di 7 giorni', () => {
  const s = resolveSchedule({
    timezone: 'UTC', programs: { N: [{ from: '00:00', brightness: 1 }] }, default: 'N',
    dates: { '2026-10-01': 'N', '2026-10-20': 'N', '2026-11-01': 'N' },
  });
  assert.deepEqual(Object.keys(pruneDates(s, '2026-10-25').dates), ['2026-10-20', '2026-11-01']);
  assert.equal(Object.keys(s.dates).length, 3); // l'originale non cambia
});

test('localParts e clockMinutes', () => {
  assert.deepEqual(localParts(Date.parse('2026-12-31T23:30:00Z'), 'Europe/Rome'), { date: '2027-01-01', minutes: 30 });
  assert.equal(clockMinutes('04:00'), 240);
  assert.equal(clockMinutes('4:00'), null);
  assert.equal(clockMinutes('24:00'), null);
});

test('predefiniti: programma "Normale" al 100% tutto il giorno, riavvio di Chrome alle 04:00', () => {
  const s = resolveSchedule({});
  assert.deepEqual(s, DEFAULT_SCHEDULE);
  assert.deepEqual(stateAt(s, Date.parse('2026-05-01T03:00:00Z')), { program: 'Normale', change: 0, from: '00:00', brightness: 1, blackout: false });
});

test('file sbagliati: messaggi chiari', () => {
  const bad = (raw, re) => assert.throws(() => resolveSchedule(raw), re);
  bad({ timezone: 'Marte/Base' }, /fuso orario/);
  bad({ timezone: 3 }, /fuso orario/);
  bad({ latitude: 100 }, /latitude/);
  bad({ bands: [] }, /programma "Normale": serve almeno un cambio/);
  bad({ programs: {} }, /almeno un programma/);
  bad({ programs: { N: [{ from: '7:00', brightness: 1 }] }, default: 'N' }, /programma "N", cambio 1: from/);
  bad({ programs: { N: [{ from: 'noon', brightness: 1 }] }, default: 'N' }, /cambio 1: from/);
  bad({ programs: { N: [{ from: '07:00' }] }, default: 'N' }, /cambio 1: serve brightness/);
  bad({ programs: { N: [{ from: '07:00', brightness: 1, blackout: true }] }, default: 'N' }, /serve brightness/);
  bad({ programs: { N: [{ from: '07:00', brightness: 1.5 }] }, default: 'N' }, /brightness da 0 a 1/);
  bad({ programs: { N: [{ from: '07:00', brightness: 1 }] }, default: 'X' }, /default: programma "X" inesistente/);
  bad({ weekdays: { lun: 'Normale' } }, /weekdays: giorno "lun"/);
  bad({ weekdays: { mon: 'X' } }, /weekdays\.mon: programma "X" inesistente/);
  bad({ dates: { '2026-13-01': 'Normale' } }, /dates: data "2026-13-01"/);
  bad({ dates: { '2026-10-31': 'X' } }, /dates\.2026-10-31: programma "X" inesistente/);
  bad({ programs: { '': [{ from: '00:00', brightness: 1 }] }, default: '' }, /nome di programma/);
  bad({ restartChromeAt: '4' }, /restartChromeAt/);
  assert.equal(resolveSchedule({ restartChromeAt: null }).restartChromeAt, null);
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/scheduler/schedule.test.js`
Expected: FAIL (`changeStarts`, `programFor`, `upcoming`… non esportati).

- [ ] **Step 3: Implementa** — sostituisci tutto `server/scheduler/schedule.js`:

```js
import SunCalc from 'suncalc';

const CLOCK = /^([01]\d|2[0-3]):([0-5]\d)$/;
const SUN = /^(sunrise|sunset)(?:([+-])(\d{1,3}))?$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

export const DEFAULT_SCHEDULE = {
  timezone: 'Europe/Rome',
  latitude: 40.7259,
  longitude: 8.5557,
  programs: { Normale: [{ from: '00:00', brightness: 1 }] },
  default: 'Normale',
  weekdays: {},
  dates: {},
  restartChromeAt: '04:00',
};

export function clockMinutes(text) {
  const m = CLOCK.exec(text);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const isObject = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const validDate = (d) => DATE.test(d) && !Number.isNaN(Date.parse(`${d}T12:00:00Z`)) && new Date(`${d}T12:00:00Z`).toISOString().startsWith(d);

function resolveChanges(list, where) {
  if (!Array.isArray(list) || list.length === 0) throw new Error(`${where}: serve almeno un cambio`);
  return list.map((c, i) => {
    const at = `${where}, cambio ${i + 1}`;
    if (typeof c?.from !== 'string' || (!CLOCK.test(c.from) && !SUN.test(c.from))) {
      throw new Error(`${at}: from deve essere "HH:MM", "sunrise" o "sunset" (anche "sunset+30")`);
    }
    const blackout = c.blackout === true;
    if (blackout === (c.brightness !== undefined)) throw new Error(`${at}: serve brightness (0–1) oppure blackout: true`);
    if (blackout) return { from: c.from, blackout: true };
    if (!Number.isFinite(c.brightness) || c.brightness < 0 || c.brightness > 1) throw new Error(`${at}: brightness da 0 a 1`);
    return { from: c.from, brightness: c.brightness };
  });
}

export function resolveSchedule(raw = {}) {
  // Formato del piano 4: una sola lista di fasce, che diventa il programma "Normale".
  const { bands, ...rest } = raw;
  const legacy = bands !== undefined && raw.programs === undefined;
  const s = { ...DEFAULT_SCHEDULE, ...rest, ...(legacy ? { programs: { Normale: bands }, default: 'Normale' } : {}) };
  if (typeof s.timezone !== 'string') throw new Error('orari: fuso orario mancante (es. "Europe/Rome")');
  try {
    new Intl.DateTimeFormat('it-IT', { timeZone: s.timezone });
  } catch {
    throw new Error(`orari: fuso orario sconosciuto "${s.timezone}"`);
  }
  if (!Number.isFinite(s.latitude) || Math.abs(s.latitude) > 90) throw new Error('orari: latitude da -90 a 90');
  if (!Number.isFinite(s.longitude) || Math.abs(s.longitude) > 180) throw new Error('orari: longitude da -180 a 180');
  if (!isObject(s.programs) || Object.keys(s.programs).length === 0) throw new Error('orari: serve almeno un programma');
  const programs = {};
  for (const [name, list] of Object.entries(s.programs)) {
    if (name.trim() === '' || name.length > 40) throw new Error(`orari: nome di programma non valido "${name}" (da 1 a 40 caratteri)`);
    programs[name] = resolveChanges(list, `orari: programma "${name}"`);
  }
  const known = (name, where) => {
    if (typeof name !== 'string' || !Object.hasOwn(programs, name)) throw new Error(`${where}: programma "${name}" inesistente`);
    return name;
  };
  known(s.default, 'orari: default');
  if (!isObject(s.weekdays)) throw new Error('orari: weekdays deve essere un oggetto');
  const weekdays = {};
  for (const [day, name] of Object.entries(s.weekdays)) {
    if (!WEEKDAYS.includes(day)) throw new Error(`orari: weekdays: giorno "${day}" sconosciuto (${WEEKDAYS.join(', ')})`);
    weekdays[day] = known(name, `orari: weekdays.${day}`);
  }
  if (!isObject(s.dates)) throw new Error('orari: dates deve essere un oggetto');
  const dates = {};
  for (const date of Object.keys(s.dates).sort()) {
    if (!validDate(date)) throw new Error(`orari: dates: data "${date}" non valida (AAAA-MM-GG)`);
    dates[date] = known(s.dates[date], `orari: dates.${date}`);
  }
  if (s.restartChromeAt !== null && clockMinutes(s.restartChromeAt) === null) {
    throw new Error('orari: restartChromeAt deve essere "HH:MM" oppure null');
  }
  return {
    timezone: s.timezone, latitude: s.latitude, longitude: s.longitude,
    programs, default: s.default, weekdays, dates, restartChromeAt: s.restartChromeAt,
  };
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

export const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);
export const weekdayOf = (date) => WEEKDAYS[new Date(`${date}T12:00:00Z`).getUTCDay()];

// Istante (ms) dell'ora locale date + minutes nel fuso timezone.
export function localToMs(date, minutes, timezone) {
  const wanted = Date.parse(`${date}T00:00:00Z`) + minutes * 60000;
  let ms = wanted;
  for (let k = 0; k < 2; k++) {
    const p = localParts(ms, timezone);
    ms += wanted - (Date.parse(`${p.date}T00:00:00Z`) + p.minutes * 60000);
  }
  return ms;
}

// Programma di un giorno: data, poi giorno della settimana, poi predefinito.
export function programFor(schedule, date) {
  return schedule.dates[date] ?? schedule.weekdays[weekdayOf(date)] ?? schedule.default;
}

const sunTimes = (schedule, date) => SunCalc.getTimes(new Date(`${date}T12:00:00Z`), schedule.latitude, schedule.longitude);

// Minuto d'inizio di ogni cambio nel giorno date (AAAA-MM-GG); null se il sole non sorge o non tramonta.
export function changeStarts(schedule, changes, date) {
  let sun = null;
  return changes.map((change) => {
    const clock = clockMinutes(change.from);
    if (clock !== null) return clock;
    const [, event, sign, offset] = SUN.exec(change.from);
    sun ??= sunTimes(schedule, date);
    const instant = sun[event].getTime();
    if (!Number.isFinite(instant)) return null;
    const delta = (sign === '-' ? -1 : 1) * Number(offset ?? 0);
    return Math.min(24 * 60 - 1, Math.max(0, localParts(instant, schedule.timezone).minutes + delta));
  });
}

// Indice del cambio iniziato più tardi entro limit (a pari ora vince quello che viene dopo nel programma).
function latest(starts, limit) {
  let best = null;
  starts.forEach((start, i) => {
    if (start === null || start > limit) return;
    if (best === null || start >= starts[best]) best = i;
  });
  return best;
}

const describeChange = (program, i, c) => ({
  program, change: i, from: c.from, brightness: c.blackout ? null : c.brightness, blackout: c.blackout === true,
});

// Stato all'istante ms: l'ultimo cambio iniziato oggi, altrimenti l'ultimo del giorno prima (anche di un altro programma).
export function stateAt(schedule, ms) {
  const { date, minutes } = localParts(ms, schedule.timezone);
  for (const [day, limit] of [[date, minutes], [addDays(date, -1), 24 * 60]]) {
    const program = programFor(schedule, day);
    const changes = schedule.programs[program];
    const i = latest(changeStarts(schedule, changes, day), limit);
    if (i !== null) return describeChange(program, i, changes[i]);
  }
  return { program: null, change: null, from: null, brightness: 1, blackout: false };
}

// Cambi previsti dopo ms, oggi e nei days giorni seguenti, in ordine di tempo.
export function upcoming(schedule, ms, days = 2) {
  const { date } = localParts(ms, schedule.timezone);
  const out = [];
  for (let k = 0; k <= days; k++) {
    const day = addDays(date, k);
    const program = programFor(schedule, day);
    const changes = schedule.programs[program];
    changeStarts(schedule, changes, day).forEach((minutes, i) => {
      if (minutes === null) return;
      const at = localToMs(day, minutes, schedule.timezone);
      if (at > ms) out.push({ at, ...describeChange(program, i, changes[i]) });
    });
  }
  return out.sort((a, b) => a.at - b.at);
}

// Primo cambio previsto che modifica davvero luminosità o spegnimento.
export function nextDifferent(schedule, ms) {
  const now = stateAt(schedule, ms);
  for (const c of upcoming(schedule, ms)) {
    const s = stateAt(schedule, c.at);
    if (s.blackout !== now.blackout || s.brightness !== now.brightness) return { at: c.at, ...s };
  }
  return null;
}

const isoOf = (t) => (Number.isFinite(t) ? new Date(t).toISOString() : null);

// La giornata di ms per il pannello: programma, cambi in ore effettive, alba e tramonto.
export function dayView(schedule, ms) {
  const { date } = localParts(ms, schedule.timezone);
  const program = programFor(schedule, date);
  const changes = schedule.programs[program];
  const starts = changeStarts(schedule, changes, date);
  const sun = sunTimes(schedule, date);
  const list = changes.map((c, i) => ({ ...c, at: starts[i] === null ? null : isoOf(localToMs(date, starts[i], schedule.timezone)) }));
  list.sort((a, b) => (a.at === null) - (b.at === null) || String(a.at).localeCompare(String(b.at)));
  return { date, program, changes: list, sunrise: isoOf(sun.sunrise.getTime()), sunset: isoOf(sun.sunset.getTime()) };
}

// Copia degli orari senza le date più vecchie di keepDays rispetto a today.
export function pruneDates(schedule, today, keepDays = 7) {
  const oldest = addDays(today, -keepDays);
  return { ...schedule, dates: Object.fromEntries(Object.entries(schedule.dates).filter(([d]) => d >= oldest)) };
}
```

- [ ] **Step 4: Nuovo `config/schedule.json`** — sostituisci tutto il file:

```json
{
  "timezone": "Europe/Rome",
  "latitude": 40.7259,
  "longitude": 8.5557,
  "programs": {
    "Normale": [
      { "from": "07:00", "brightness": 1 },
      { "from": "sunset", "brightness": 0.4 },
      { "from": "23:00", "brightness": 0.25 }
    ]
  },
  "default": "Normale",
  "weekdays": {},
  "dates": {},
  "restartChromeAt": "04:00"
}
```

- [ ] **Step 5: Aggiorna i test che usano la forma vecchia**

In `test/config.test.js` sostituisci il test `'schedule.json è valido'` con:

```js
test('schedule.json è valido: programma "Normale", l\'opera non si spegne mai', () => {
  const s = resolveSchedule(read('schedule.json'));
  assert.equal(s.timezone, 'Europe/Rome');
  assert.equal(s.default, 'Normale');
  assert.ok(Object.values(s.programs).flat().every((c) => c.blackout !== true));
});
```

In `test/scheduler/day.test.js` (il file sparisce nel Task 3; per ora deve restare verde) sostituisci le due attese con `band`:

```js
  assert.deepEqual(applied, [
    { program: 'Normale', change: 0, from: '00:00', brightness: 1, blackout: false },
    { program: 'Normale', change: 1, from: '12:00', brightness: 0.5, blackout: false },
    { program: 'Normale', change: 2, from: '22:00', brightness: null, blackout: true },
  ]);
  assert.deepEqual(day.status(), { program: 'Normale', change: 2, from: '22:00', brightness: null, blackout: true, since: new Date(t).toISOString() });
```

In `test/app-schedule.test.js`, nel test `'schedule.json sbagliato: errore nello stato, opera al 100%'`, sostituisci `/almeno una fascia/` con `/almeno un cambio/`.

- [ ] **Step 6: Esegui i test**

Run: `npm test`
Expected: PASS, nessun fallimento.

- [ ] **Step 7: Commit**

```bash
git add server/scheduler/schedule.js config/schedule.json test/scheduler/schedule.test.js test/config.test.js test/scheduler/day.test.js test/app-schedule.test.js
git commit -m "Orari a programmi: calendario per data e giorno della settimana, programma Normale senza spegnimento

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 2: Stato manuale su file e scrittura atomica

**Files:**
- Create: `server/files.js`, `server/manual.js`
- Test: `test/files.test.js`, `test/manual.test.js`

**Interfaces:**
- Produces: `writeJsonAtomic(file, value, { mode } = {})` (crea la cartella; file temporaneo nella stessa cartella e rinomina; se fallisce il file di prima resta intatto e il temporaneo sparisce). `createManualState({ file, now = () => Date.now(), log })` → `{ get(t = now()) → { off: { since } | null, brightness: { value, since, until } | null }, setOff(off, t = now()), setBrightness(value, t, untilMs | null), clearBrightness(), expire(t = now()) → boolean }`. `since`/`until` sono stringhe ISO (`until` può essere `null`: nessuna scadenza). `get(t)` non restituisce una luminosità scaduta; `expire(t)` la cancella anche dal file.

- [ ] **Step 1: Scrivi i test che falliscono**

`test/files.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeJsonAtomic } from '../server/files.js';

test('writeJsonAtomic: JSON leggibile, cartella creata, permessi, nessun file temporaneo', () => {
  const dir = mkdtempSync(join(tmpdir(), 'files-'));
  try {
    const file = join(dir, 'sub', 'a.json');
    writeJsonAtomic(file, { a: 1 });
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 1 });
    writeJsonAtomic(file, { a: 2 }, { mode: 0o600 });
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 2 });
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.deepEqual(readdirSync(join(dir, 'sub')), ['a.json']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('writeJsonAtomic: se la scrittura fallisce il file di prima resta intatto', () => {
  const dir = mkdtempSync(join(tmpdir(), 'files-'));
  try {
    const file = join(dir, 'a.json');
    writeJsonAtomic(file, { a: 1 });
    assert.throws(() => writeJsonAtomic(file, { b: 1n }), /BigInt/);
    assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { a: 1 });
    assert.deepEqual(readdirSync(dir), ['a.json']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
```

`test/manual.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createManualState } from '../server/manual.js';

const T0 = Date.parse('2026-10-25T18:00:00Z');
const HOUR = 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString();

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'manual-'));
  const file = join(dir, 'manual.json');
  const t = { v: T0 };
  const warnings = [];
  const log = { warn: (m) => warnings.push(m) };
  const make = () => createManualState({ file, now: () => t.v, log });
  return { dir, file, t, warnings, make, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('opera spenta: resta finché non si riaccende, anche dopo un riavvio', () => {
  const s = setup();
  try {
    const m = s.make();
    assert.deepEqual(m.get(), { off: null, brightness: null });
    m.setOff(true);
    assert.deepEqual(m.get().off, { since: iso(T0) });
    s.t.v += 1000;
    m.setOff(true); // già spenta: l'ora resta quella della prima volta
    assert.deepEqual(m.get().off, { since: iso(T0) });
    const again = s.make();
    assert.deepEqual(again.get().off, { since: iso(T0) });
    again.setOff(false);
    assert.equal(again.get().off, null);
    assert.equal(s.make().get().off, null);
  } finally {
    s.done();
  }
});

test('luminosità a mano: valida fino a until, poi expire la cancella anche dal file', () => {
  const s = setup();
  try {
    const m = s.make();
    m.setBrightness(0.6, T0, T0 + HOUR);
    assert.deepEqual(m.get().brightness, { value: 0.6, since: iso(T0), until: iso(T0 + HOUR) });
    assert.equal(m.expire(), false);
    s.t.v = T0 + HOUR;
    assert.equal(m.get().brightness, null);
    assert.equal(m.expire(), true);
    assert.equal(m.expire(), false);
    assert.equal(JSON.parse(readFileSync(s.file, 'utf8')).brightness, null);
  } finally {
    s.done();
  }
});

test('luminosità senza scadenza (until null) e clearBrightness', () => {
  const s = setup();
  try {
    const m = s.make();
    m.setBrightness(0.3, T0, null);
    s.t.v = T0 + 100 * HOUR;
    assert.equal(m.get().brightness.value, 0.3);
    assert.equal(s.make().get().brightness.until, null);
    m.clearBrightness();
    assert.equal(m.get().brightness, null);
    assert.equal(s.make().get().brightness, null);
  } finally {
    s.done();
  }
});

test('file illeggibile o con valori sbagliati: si riparte senza stato manuale', () => {
  const s = setup();
  try {
    writeFileSync(s.file, '{rotto');
    assert.deepEqual(s.make().get(), { off: null, brightness: null });
    assert.match(s.warnings.join(), /illeggibile/);
    writeFileSync(s.file, JSON.stringify({ off: { since: 3 }, brightness: { value: 7, since: 'x', until: null } }));
    assert.deepEqual(s.make().get(), { off: null, brightness: null });
  } finally {
    s.done();
  }
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/files.test.js test/manual.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implementa**

`server/files.js`:

```js
import { mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';

// Scrive JSON senza lasciare mai un file a metà: file temporaneo nella stessa cartella, poi rinomina.
export function writeJsonAtomic(file, value, { mode } = {}) {
  const dir = dirname(file);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `.${basename(file)}.${randomBytes(4).toString('hex')}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, mode === undefined ? undefined : { mode });
    renameSync(tmp, file);
  } catch (err) {
    rmSync(tmp, { force: true });
    throw err;
  }
}
```

`server/manual.js`:

```js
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
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/files.test.js test/manual.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/files.js server/manual.js test/files.test.js test/manual.test.js
git commit -m "Stato manuale su file (opera spenta, luminosità a mano) e scrittura JSON atomica

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 3: L'opera: precedenza tra comandi a mano e orari

**Files:**
- Create: `server/opera.js`
- Delete: `server/scheduler/day.js`, `test/scheduler/day.test.js`
- Modify: `server/app.js`, `server/tools/cmd.js` (solo commenti), `test/app-schedule.test.js`
- Test: `test/opera.test.js`

**Interfaces:**
- Consumes: `stateAt`, `upcoming`, `nextDifferent` (Task 1); `createManualState` (Task 2); `display.set`, `display.desired` (piano 3).
- Produces: `createOpera({ schedule, manual, apply, now, tickMs = 30000, log })` → `{ applyNow() → Promise<{ changed, applied }>, start(), stop(), setOff(boolean) → Promise<{ changed, applied }>, setBrightness(number | null) → Promise<{ changed, applied }>, setSchedule(schedule) → Promise, schedule() → schedule, status() }`. `apply(e)` riceve `{ blackout, brightness, origin, program }` e può restituire `{ applied }`. `status()` → `{ on, brightness, origin: 'manual-off' | 'manual-brightness' | 'program', program, from, until: ISO | null, next: { program, brightness, blackout } | null, manual: { off: ISO | null, brightness: { value, until } | null }, since: ISO | null }`. In `app.js` la variabile `opera` sostituisce `daySchedule`; `/api/status.schedule` = `{ ...opera.status(), error }`.

- [ ] **Step 1: Scrivi i test che falliscono** — `test/opera.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createOpera } from '../server/opera.js';
import { createManualState } from '../server/manual.js';
import { resolveSchedule } from '../server/scheduler/schedule.js';

const quiet = { info() {}, warn() {} };
const schedule = resolveSchedule({
  timezone: 'UTC',
  programs: { N: [{ from: '00:00', brightness: 1 }, { from: '12:00', brightness: 0.5 }, { from: '22:00', brightness: 0.25 }] },
  default: 'N',
});
const T = (hhmm) => Date.parse(`2026-01-01T${hhmm}:00Z`);

function setup({ apply, log = quiet, tickMs } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'opera-'));
  const t = { v: T('11:00') };
  const applied = [];
  const manual = createManualState({ file: join(dir, 'manual.json'), now: () => t.v });
  const opera = createOpera({
    schedule, manual, now: () => t.v, log, tickMs,
    apply: apply ?? (async (e) => { applied.push(e.blackout ? 'spenta' : e.brightness); return { applied: true }; }),
  });
  return { t, applied, opera, manual, done: () => { opera.stop(); rmSync(dir, { recursive: true, force: true }); } };
}

test('programma: applica subito, poi solo quando cambia; stato con "fino a quando" e "poi"', async () => {
  const s = setup();
  try {
    assert.deepEqual(await s.opera.applyNow(), { changed: true, applied: true });
    assert.deepEqual(await s.opera.applyNow(), { changed: false, applied: true });
    s.t.v = T('12:00');
    await s.opera.applyNow();
    assert.deepEqual(s.applied, [1, 0.5]);
    assert.deepEqual(s.opera.status(), {
      on: true, brightness: 0.5, origin: 'program', program: 'N', from: '12:00',
      until: '2026-01-01T22:00:00.000Z', next: { program: 'N', brightness: 0.25, blackout: false },
      manual: { off: null, brightness: null }, since: '2026-01-01T12:00:00.000Z',
    });
  } finally {
    s.done();
  }
});

test('opera spenta a mano: vince sugli orari e resta ai cambi; riaccesa torna agli orari', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setOff(true);
    const st = s.opera.status();
    assert.equal(st.on, false);
    assert.equal(st.origin, 'manual-off');
    assert.equal(st.until, null);
    assert.equal(st.manual.off, '2026-01-01T11:00:00.000Z');
    s.t.v = T('12:30');
    await s.opera.applyNow();
    assert.deepEqual(s.applied, [1, 'spenta']);
    await s.opera.setOff(false);
    assert.deepEqual(s.applied, [1, 'spenta', 0.5]);
    assert.equal(s.opera.status().origin, 'program');
  } finally {
    s.done();
  }
});

test('luminosità a mano: fino al prossimo cambio previsto, poi gli orari', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setBrightness(0.8);
    const st = s.opera.status();
    assert.equal(st.origin, 'manual-brightness');
    assert.equal(st.brightness, 0.8);
    assert.equal(st.until, '2026-01-01T12:00:00.000Z');
    assert.deepEqual(st.next, { program: 'N', brightness: 0.5, blackout: false });
    assert.deepEqual(st.manual.brightness, { value: 0.8, until: '2026-01-01T12:00:00.000Z' });
    s.t.v = T('12:00');
    await s.opera.applyNow();
    assert.deepEqual(s.applied, [1, 0.8, 0.5]);
    assert.equal(s.manual.get().brightness, null);
  } finally {
    s.done();
  }
});

test('riaccendendo resta la luminosità a mano ancora valida; null torna agli orari', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setBrightness(0.8);
    await s.opera.setOff(true);
    await s.opera.setOff(false);
    assert.equal(s.applied.at(-1), 0.8);
    await s.opera.setBrightness(null);
    assert.equal(s.applied.at(-1), 1);
    assert.equal(s.opera.status().origin, 'program');
  } finally {
    s.done();
  }
});

test('i comandi applicano sempre, anche se lo stato non cambia', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setOff(false);
    assert.deepEqual(s.applied, [1, 1]);
  } finally {
    s.done();
  }
});

test('apply che fallisce: avviso e nuovo tentativo al controllo successivo', async () => {
  const warnings = [];
  let fail = true;
  const s = setup({ apply: async () => { if (fail) throw new Error('giù'); }, log: { info() {}, warn: (m) => warnings.push(m) } });
  try {
    assert.deepEqual(await s.opera.applyNow(), { changed: false, applied: false });
    assert.match(warnings.join(), /giù/);
    fail = false;
    assert.equal((await s.opera.applyNow()).changed, true);
  } finally {
    s.done();
  }
});

test('setSchedule: i nuovi orari valgono subito', async () => {
  const s = setup();
  try {
    await s.opera.applyNow();
    await s.opera.setSchedule(resolveSchedule({ timezone: 'UTC', programs: { M: [{ from: '00:00', brightness: 0.3 }] }, default: 'M' }));
    assert.equal(s.applied.at(-1), 0.3);
    assert.equal(s.opera.schedule().default, 'M');
  } finally {
    s.done();
  }
});

test('start controlla ogni tickMs; stop ferma', async () => {
  const s = setup({ tickMs: 20 });
  try {
    s.t.v = T('11:59');
    await s.opera.applyNow();
    s.opera.start();
    s.t.v = T('12:01');
    const end = Date.now() + 2000;
    while (s.applied.length < 2 && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
    s.opera.stop();
    s.t.v = T('23:00');
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(s.applied, [1, 0.5]);
  } finally {
    s.done();
  }
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/opera.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implementa `server/opera.js`**

```js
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
    async setSchedule(next) {
      sched = next;
      return check();
    },
    schedule: () => sched,
    status,
  };
}
```

- [ ] **Step 4: Collega `server/app.js`**

1. Negli import sostituisci `import { createDayScheduler } from './scheduler/day.js';` con:

```js
import { createManualState } from './manual.js';
import { createOpera } from './opera.js';
```

2. Sostituisci il blocco `const daySchedule = createDayScheduler({ … });` con:

```js
  const manual = createManualState({ file: join(dataDir, 'manual.json'), now, log });
  const opera = createOpera({
    schedule: schedule.value,
    manual,
    // Spenta: la luminosità resta com'è, la riaccensione la reimposta.
    apply: (e) => display.set(e.blackout ? { blackout: true } : { brightness: e.brightness, blackout: false }),
    now,
    tickMs: scheduleTickMs,
    log,
  });
```

3. In `/api/status` sostituisci `schedule: { ...daySchedule.status(), error: schedule.error },` con `schedule: { ...opera.status(), error: schedule.error },`.

4. In `POST /api/command` sostituisci il ramo `if (msg?.command === 'brightness' || msg?.command === 'blackout') { … }` con:

```js
      if (msg?.command === 'brightness' || msg?.command === 'blackout') {
        const { value } = msg;
        if (value === undefined) return send(400, { error: 'manca il valore' });
        if (msg.command === 'brightness' && !(Number.isFinite(value) && value >= 0 && value <= 1)) {
          return send(400, { error: 'brightness: numero da 0 a 1' });
        }
        if (msg.command === 'blackout' && typeof value !== 'boolean') return send(400, { error: 'blackout: true o false' });
        // blackout = interruttore "Opera spenta"; brightness = luminosità a mano fino al prossimo cambio.
        const result = msg.command === 'blackout' ? await opera.setOff(value) : await opera.setBrightness(value);
        return send(200, { ok: true, applied: result.applied, display: display.desired(), vx400Connected: vx400?.status().connected ?? false });
      }
```

5. In `start()` sostituisci `await daySchedule.applyNow();` e `daySchedule.start();` con `await opera.applyNow();` e `opera.start();` (il commento "Prima del VX400…" resta sopra). In `stop()` sostituisci `daySchedule.stop();` con `opera.stop();`.

- [ ] **Step 5: Togli `day.js` e aggiorna i test e i commenti**

```bash
git rm server/scheduler/day.js test/scheduler/day.test.js
```

In `test/app-schedule.test.js`, nel primo test (`'riavvio durante il blackout…'`), sostituisci `assert.equal(status.schedule.blackout, true);` con:

```js
      assert.equal(status.schedule.on, false);
      assert.equal(status.schedule.origin, 'program');
```

e aggiungi in fondo al file:

```js
test('blackout da npm run cmd: opera spenta a mano, resta dopo un riavvio del server', async () => {
  const root = mkdtempSync(join(tmpdir(), 'app-manual-'));
  const configDir = join(root, 'config');
  mkdirSync(configDir);
  copyFileSync(join(repo, 'config', 'metrics.json'), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources: [] }));
  const make = () => createApp({ configDir, dataDir: join(root, 'data'), rootDir: repo, port: 0, log: quiet });
  try {
    let app = make();
    let { port } = await app.start();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/command`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ command: 'blackout', value: true }),
      });
      assert.equal(res.status, 200);
    } finally {
      await app.stop();
    }
    app = make();
    ({ port } = await app.start());
    try {
      const status = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
      assert.equal(status.schedule.origin, 'manual-off');
      assert.deepEqual(status.display, { brightness: 1, blackout: true });
    } finally {
      await app.stop();
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
```

In `server/tools/cmd.js` sostituisci le due righe di commento di `brightness` e `blackout` con:

```js
//   npm run cmd -- brightness 0.4          (luminosità a mano fino al prossimo cambio degli orari)
//   npm run cmd -- blackout on             (opera spenta a mano, anche dopo un riavvio; off per riaccendere)
```

- [ ] **Step 6: Esegui i test**

Run: `node --test test/opera.test.js test/app-schedule.test.js test/app-vx400.test.js`, poi `npm test`
Expected: PASS. (`grep -rn "day.js\|daySchedule" server test` non trova nulla.)

- [ ] **Step 7: Commit**

```bash
git add server/opera.js server/app.js server/tools/cmd.js test/opera.test.js test/app-schedule.test.js
git commit -m "Opera: spenta a mano, luminosità a mano e orari con precedenza; stato con fino a quando e poi

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 4: Parametri delle scene dichiarati e validati

**Files:**
- Create: `shared/params.js`
- Modify: `renderer/context.js`
- Test: `test/params.test.js`

**Interfaces:**
- Produces: `normalizeParams(defs)` → `{ chiave: { type: 'number', label, min, max, step, unit, default } | { type: 'boolean' | 'color' | 'text', label, default } | { type: 'choice', label, options, default } }` (voci senza senso scartate); `resolveParams(defs, values)` → valori validati (stessa funzione già esportata da `renderer/context.js`, ora ripresa da `shared/params.js`).

- [ ] **Step 1: Scrivi i test che falliscono** — `test/params.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeParams, resolveParams } from '../shared/params.js';
import { resolveParams as fromContext } from '../renderer/context.js';

test('formato attuale (min, max, default): number con label uguale alla chiave', () => {
  assert.deepEqual(normalizeParams({ pulse: { min: 0, max: 1, default: 0.3 } }), {
    pulse: { type: 'number', label: 'pulse', min: 0, max: 1, step: null, unit: null, default: 0.3 },
  });
});

test('tipi espliciti e dedotti', () => {
  const n = normalizeParams({
    speed: { type: 'number', label: 'Velocità', min: 0, max: 2, step: 0.1, default: 1, unit: '×' },
    tint: { type: 'color', label: 'Colore', default: '#FF7800' },
    rain: { label: 'Pioggia', default: false },
    mode: { type: 'choice', label: 'Modo', options: ['onde', 'punti'], default: 'onde' },
    word: { default: 'ciao' },
  });
  assert.deepEqual(n.speed, { type: 'number', label: 'Velocità', min: 0, max: 2, step: 0.1, unit: '×', default: 1 });
  assert.deepEqual(n.tint, { type: 'color', label: 'Colore', default: '#ff7800' });
  assert.deepEqual(n.rain, { type: 'boolean', label: 'Pioggia', default: false });
  assert.deepEqual(n.mode, { type: 'choice', label: 'Modo', options: ['onde', 'punti'], default: 'onde' });
  assert.deepEqual(n.word, { type: 'text', label: 'word', default: 'ciao' });
});

test('voci senza senso scartate; default riportati nei limiti', () => {
  assert.deepEqual(normalizeParams(null), {});
  assert.deepEqual(normalizeParams([1]), {});
  const n = normalizeParams({
    a: 3, b: { type: 'choice', options: [] }, c: { min: 0, max: 1, default: 5 }, d: { type: 'color', default: 'rosso' }, e: { min: 2, max: 1 },
  });
  assert.deepEqual(Object.keys(n), ['c', 'd']);
  assert.equal(n.c.default, 1);
  assert.equal(n.d.default, '#ffffff');
});

test('resolveParams: valori validati per tipo, chiavi sconosciute scartate, mancanti = default', () => {
  const defs = {
    speed: { min: 0, max: 2, step: 0.5, default: 1 },
    tint: { type: 'color', default: '#000000' },
    rain: { default: false },
    mode: { type: 'choice', options: ['a', 'b'], default: 'a' },
  };
  assert.deepEqual(resolveParams(defs, { speed: 1.3, tint: '#ABCDEF', rain: true, mode: 'b', other: 1 }), { speed: 1.5, tint: '#abcdef', rain: true, mode: 'b' });
  assert.deepEqual(resolveParams(defs, { speed: 9, tint: 'blu', rain: 'sì', mode: 'c' }), { speed: 2, tint: '#000000', rain: false, mode: 'a' });
  assert.deepEqual(resolveParams(defs), { speed: 1, tint: '#000000', rain: false, mode: 'a' });
  assert.equal(resolveParams({ x: { min: 0, max: 1, step: 0.1, default: 0 } }, { x: 0.3 }).x, 0.3);
});

test('renderer/context.js usa la stessa resolveParams', () => {
  assert.equal(fromContext, resolveParams);
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/params.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implementa `shared/params.js`**

```js
// Parametri delle scene (spec del pannello §3.1): dichiarazione normalizzata e valori validati.
// Usato dal renderer (valori passati alla scena) e dal server (catalogo, playlist, prova dal vivo).
const COLOR = /^#[0-9a-f]{6}$/i;
const TYPES = new Set(['number', 'color', 'boolean', 'choice', 'text']);
const finite = (v) => (Number.isFinite(v) ? v : null);

function typeOf(def) {
  if (TYPES.has(def.type)) return def.type;
  const d = def.default;
  if (typeof d === 'boolean') return 'boolean';
  if (typeof d === 'string') return COLOR.test(d) ? 'color' : Array.isArray(def.options) ? 'choice' : 'text';
  return 'number';
}

const clamp = (v, def) => Math.min(def.max ?? Infinity, Math.max(def.min ?? -Infinity, v));

function normalizeOne(key, def) {
  const type = typeOf(def);
  const label = typeof def.label === 'string' && def.label.trim() !== '' ? def.label.slice(0, 60) : key;
  if (type === 'number') {
    const min = finite(def.min);
    const max = finite(def.max);
    if (min !== null && max !== null && min > max) return null;
    const step = Number.isFinite(def.step) && def.step > 0 ? def.step : null;
    const unit = typeof def.unit === 'string' ? def.unit.slice(0, 10) : null;
    const n = { type, label, min, max, step, unit };
    n.default = clamp(Number.isFinite(def.default) ? def.default : (min ?? 0), n);
    return n;
  }
  if (type === 'boolean') return { type, label, default: def.default === true };
  if (type === 'color') return { type, label, default: COLOR.test(def.default ?? '') ? def.default.toLowerCase() : '#ffffff' };
  if (type === 'choice') {
    const options = Array.isArray(def.options) ? def.options.filter((o) => typeof o === 'string').slice(0, 50) : [];
    if (options.length === 0) return null;
    return { type, label, options, default: options.includes(def.default) ? def.default : options[0] };
  }
  return { type, label, default: typeof def.default === 'string' ? def.default.slice(0, 200) : '' };
}

export function normalizeParams(defs) {
  const out = {};
  if (typeof defs !== 'object' || defs === null || Array.isArray(defs)) return out;
  for (const [key, def] of Object.entries(defs)) {
    if (typeof def !== 'object' || def === null || Array.isArray(def)) continue;
    const n = normalizeOne(key, def);
    if (n) out[key] = n;
  }
  return out;
}

function valueOf(def, v) {
  switch (def.type) {
    case 'number': {
      if (!Number.isFinite(v)) return def.default;
      let x = clamp(v, def);
      if (def.step) {
        const base = def.min ?? 0;
        x = clamp(Number((base + Math.round((x - base) / def.step) * def.step).toFixed(10)), def);
      }
      return x;
    }
    case 'boolean': return typeof v === 'boolean' ? v : def.default;
    case 'color': return typeof v === 'string' && COLOR.test(v) ? v.toLowerCase() : def.default;
    case 'choice': return def.options.includes(v) ? v : def.default;
    default: return typeof v === 'string' ? v.slice(0, 200) : def.default;
  }
}

// Valori per la scena: validati secondo la dichiarazione; chiavi sconosciute scartate; mancanti = default.
export function resolveParams(defs = {}, values = {}) {
  const out = {};
  for (const [key, def] of Object.entries(normalizeParams(defs))) out[key] = valueOf(def, values?.[key]);
  return out;
}
```

- [ ] **Step 4: `renderer/context.js` riprende la funzione condivisa** — sostituisci tutta la funzione `resolveParams` (dal commento `// Parametri della scena:` alla fine del file) con:

```js
// Parametri della scena: dichiarazione e valori validati, condivisi con il server.
export { resolveParams } from '../shared/params.js';
```

- [ ] **Step 5: Esegui i test**

Run: `node --test test/params.test.js test/renderer/context.test.js test/renderer/engine.test.js`, poi `npm test`
Expected: PASS (il test esistente di `resolveParams` in `context.test.js` resta verde).

- [ ] **Step 6: Commit**

```bash
git add shared/params.js renderer/context.js test/params.test.js
git commit -m "Parametri delle scene: tipi number, color, boolean, choice con etichette, condivisi tra renderer e server

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 5: Catalogo delle scene dal renderer

**Files:**
- Create: `renderer/catalog.js`, `server/catalog.js`
- Modify: `renderer/main.js`, `server/hub.js`, `server/app.js`, `test/app-renderer.test.js`
- Test: `test/renderer/catalog.test.js`, `test/catalog.test.js`, `test/hub.test.js`

**Interfaces:**
- Consumes: `normalizeParams` (Task 4).
- Produces: `buildCatalog(files, load)` → `Promise<[{ file, name, author, space, params, error }]>`; `sanitizeCatalog(list)` → stessa forma, validata; `createHub({ …, onCatalog = () => {} })` chiama `onCatalog(scenes)` per i messaggi `{ type: 'catalog', scenes }` del renderer. In `app.js`: `let catalog` e `sceneCatalog()` → una voce per ogni file di `listScenes()` (dal catalogo se c'è, altrimenti `{ file, name: file, author: null, space: 'strip', params: {}, error: null }`); `GET /api/scenes` → `{ scenes: [file], catalog: sceneCatalog() }`.

- [ ] **Step 1: Scrivi i test che falliscono**

`test/renderer/catalog.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCatalog } from '../../renderer/catalog.js';

test('buildCatalog: nome, autore, spazio e parametri; una scena che non si carica resta con l\'errore', async () => {
  const mods = {
    'a.js': { default: { name: 'A', author: 'Io', space: 'panorama', params: { s: { min: 0, max: 1, default: 0.5 } }, draw() {} } },
    'b.js': { default: { draw() {} } },
  };
  const load = async (f) => {
    if (f === 'rotta.js') throw new Error('sintassi');
    return mods[f];
  };
  const c = await buildCatalog(['a.js', 'b.js', 'rotta.js'], load);
  assert.deepEqual(c[0], {
    file: 'a.js', name: 'A', author: 'Io', space: 'panorama',
    params: { s: { type: 'number', label: 's', min: 0, max: 1, step: null, unit: null, default: 0.5 } }, error: null,
  });
  assert.deepEqual(c[1], { file: 'b.js', name: 'b.js', author: null, space: 'strip', params: {}, error: null });
  assert.deepEqual(c[2], { file: 'rotta.js', name: 'rotta.js', author: null, space: 'strip', params: {}, error: 'sintassi' });
});
```

`test/catalog.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeCatalog } from '../server/catalog.js';

test('sanitizeCatalog: solo voci con un file .js, testi accorciati, parametri normalizzati', () => {
  const c = sanitizeCatalog([
    { file: 'a.js', name: 'A'.repeat(300), params: { s: { default: 1 } }, space: 'x' },
    { file: '../x.js' },
    'boh',
    { file: 'b.js', error: 'e' },
  ]);
  assert.equal(c.length, 2);
  assert.equal(c[0].name.length, 200);
  assert.equal(c[0].space, 'strip');
  assert.equal(c[0].params.s.type, 'number');
  assert.deepEqual(c[1], { file: 'b.js', name: 'b.js', author: null, space: 'strip', params: {}, error: 'e' });
  assert.deepEqual(sanitizeCatalog(null), []);
});
```

In `test/hub.test.js` aggiungi:

```js
test('catalogo delle scene: accettato solo dal renderer', async () => {
  const got = [];
  let renderer = true;
  const h = await setup({ getSnapshot: () => ({}), isRenderer: () => renderer, onCatalog: (scenes) => got.push(scenes) });
  try {
    const r = new WebSocket(h.url);
    await nextMessage(r);
    r.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'a.js' }] }));
    renderer = false;
    const other = new WebSocket(h.url);
    await nextMessage(other);
    other.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'b.js' }] }));
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(got, [[{ file: 'a.js' }]]);
    r.close();
    other.close();
  } finally {
    await h.stop();
  }
});
```

In `test/app-renderer.test.js` sostituisci il test `'/api/scenes elenca i .js in ordine, senza bozze né file nascosti'` con:

```js
test('/api/scenes elenca i .js in ordine, senza bozze né file nascosti; catalogo dal renderer', async () => {
  await withApp({ scenes: ['b.js', 'a.js', '_bozza.js', '.x.js', 'note.txt'] }, async (port) => {
    const get = async () => (await fetch(`http://127.0.0.1:${port}/api/scenes`)).json();
    let body = await get();
    assert.deepEqual(body.scenes, ['a.js', 'b.js']);
    assert.deepEqual(body.catalog.map((s) => [s.file, s.name]), [['a.js', 'a.js'], ['b.js', 'b.js']]);
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
    await nextMessage(ws);
    ws.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'a.js', name: 'Alfa', params: { v: { min: 0, max: 1, default: 0 } } }] }));
    body = await until(async () => {
      const b = await get();
      return b.catalog[0].name === 'Alfa' ? b : null;
    });
    assert.equal(body.catalog[0].params.v.type, 'number');
    assert.equal(body.catalog[1].name, 'b.js');
    ws.close();
  });
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/renderer/catalog.test.js test/catalog.test.js test/hub.test.js test/app-renderer.test.js`
Expected: FAIL (moduli mancanti, `onCatalog` mai chiamato, `body.catalog` assente).

- [ ] **Step 3: Implementa**

`renderer/catalog.js`:

```js
import { normalizeParams } from '../shared/params.js';

// Catalogo delle scene per il pannello: nome, autore, spazio e parametri dichiarati.
// Una scena che non si carica resta nel catalogo con il solo nome del file e l'errore.
export async function buildCatalog(files, load) {
  const out = [];
  for (const file of files) {
    try {
      const scene = (await load(file))?.default;
      out.push({
        file,
        name: typeof scene?.name === 'string' ? scene.name : file,
        author: typeof scene?.author === 'string' ? scene.author : null,
        space: scene?.space === 'panorama' ? 'panorama' : 'strip',
        params: normalizeParams(scene?.params),
        error: null,
      });
    } catch (err) {
      out.push({ file, name: file, author: null, space: 'strip', params: {}, error: String(err?.message ?? err).slice(0, 300) });
    }
  }
  return out;
}
```

`server/catalog.js`:

```js
import { normalizeParams } from '../shared/params.js';

const FILE = /^[^/\\]+\.js$/;
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);

// Il catalogo arriva dal renderer: si tiene solo ciò che ha senso, con testi accorciati.
export function sanitizeCatalog(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 500)
    .filter((s) => typeof s?.file === 'string' && s.file.length <= 200 && FILE.test(s.file))
    .map((s) => ({
      file: s.file,
      name: text(s.name, 200) ?? s.file,
      author: text(s.author, 200),
      space: s.space === 'panorama' ? 'panorama' : 'strip',
      params: normalizeParams(s.params),
      error: text(s.error, 300),
    }));
}
```

In `server/hub.js`: aggiungi `onCatalog = () => {}` alle opzioni di `createHub` (dopo `onHeartbeat = () => {}`) e sostituisci il gestore `ws.on('message', …)` con:

```js
    ws.on('message', (buf) => {
      if (!renderer) return;
      let msg;
      try { msg = JSON.parse(buf); } catch { return; }
      try {
        if (msg?.type === 'heartbeat') onHeartbeat(msg);
        else if (msg?.type === 'catalog') onCatalog(msg.scenes);
      } catch (err) {
        log.warn(`Messaggio del renderer non gestito: ${err.message}`);
      }
    });
```

In `server/app.js`:

1. Import: `import { sanitizeCatalog } from './catalog.js';`
2. Dopo `let thumbnail = null;` aggiungi `let catalog = []; // scene come le ha caricate il renderer (nome, autore, parametri)`.
3. Dopo la funzione `listScenes()` aggiungi:

```js
  // Una voce per ogni file di scenes/: dal catalogo del renderer se c'è, altrimenti il solo nome del file.
  function sceneCatalog() {
    const known = new Map(catalog.map((s) => [s.file, s]));
    return listScenes().map((file) => known.get(file) ?? { file, name: file, author: null, space: 'strip', params: {}, error: null });
  }
```

4. Sostituisci la risposta di `GET /api/scenes` con `return send(200, { scenes: listScenes(), catalog: sceneCatalog() });`.
5. In `createHub({ … })` aggiungi `onCatalog: (scenes) => { catalog = sanitizeCatalog(scenes); },`.

In `renderer/main.js`:

1. Import: `import { buildCatalog } from './catalog.js';`
2. Dopo `let lastFrameLog = -Infinity;` aggiungi:

```js
let catalog = null; // scene caricate, da mandare al server (nome, autore, parametri)
const load = (file) => import(`/scenes/${encodeURIComponent(file)}?v=${Date.now()}`);

function sendCatalog() {
  if (catalog && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'catalog', scenes: catalog }));
}
```

3. Sostituisci `socket.onopen = () => { retryMs = 1000; };` con `socket.onopen = () => { retryMs = 1000; sendCatalog(); };`.
4. In `createEngine({ … })` sostituisci la riga `load: (file) => import(…),` con `load,`.
5. Nella `.then(({ scenes }) => { … })` dopo `engine.setScenes(scenes);` aggiungi:

```js
          buildCatalog(scenes, load).then((c) => {
            catalog = c;
            sendCatalog();
          });
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/renderer/catalog.test.js test/catalog.test.js test/hub.test.js test/app-renderer.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add renderer/catalog.js server/catalog.js renderer/main.js server/hub.js server/app.js test/renderer/catalog.test.js test/catalog.test.js test/hub.test.js test/app-renderer.test.js
git commit -m "Catalogo delle scene: il renderer manda nome, autore e parametri, il server non esegue le scene

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 6: Playlist: voci attivabili, salta, scegli, prova dal vivo

**Files:**
- Modify: `server/scheduler/playlist.js`
- Test: `test/scheduler/playlist.test.js`

**Interfaces:**
- Produces: `resolvePlaylist` aggiunge `enabled` (predefinito `true`) a ogni voce. `createPlaylist({ …, trialMs = TRIAL_MS })` aggiunge: `next()` (voce successiva; niente durante una prova), `show(scene)` (mostra la scena per la durata della sua voce o `defaultMinutes`, poi riprende dalla voce dopo quella in corso; lancia `Error('scena non trovata: …')`), `trial(scene, params)` (avvia o aggiorna la prova: playlist in pausa; prima volta o scena diversa → comando `scene`, poi comandi `params`; scade dopo `trialMs` senza chiamate; lancia se la scena non c'è), `endTrial()` → boolean (ripete la voce in corso), `setConfig(config)` (nuova playlist; se i parametri della voce in corso cambiano li manda subito). `current()` restituisce la scena in prova se c'è. `status()` → `{ scene, params, index, startedAt, endsAt, available, shown, trial: { scene, params, endsAt } | null }`. Esporta `TRIAL_MS` (5 minuti).

- [ ] **Step 1: Scrivi i test che falliscono** — in `test/scheduler/playlist.test.js`:

Sostituisci l'attesa di `pl.status()` nel test `'current e status'` con:

```js
  assert.deepEqual(pl.status(), {
    scene: 'a.js', params: { k: 1 }, index: 0, startedAt: new Date(0).toISOString(), endsAt: new Date(MIN).toISOString(),
    available: 1, shown: false, trial: null,
  });
```

Sostituisci `assert.deepEqual(resolvePlaylist({}), { defaultMinutes: 5, items: [] });` con le stesse righe più:

```js
  assert.deepEqual(resolvePlaylist({ items: [{ scene: 'a.js' }] }).items[0], { scene: 'a.js', minutes: 5, params: {}, enabled: true });
  bad({ items: [{ scene: 'a.js', enabled: 'no' }] }, /voce 1: enabled/);
```

(la funzione `bad` è già definita in quel test). Aggiungi in fondo:

```js
test('voci disattivate: si saltano', () => {
  const { pl, timers, names } = setup({ items: [{ scene: 'a.js' }, { scene: 'b.js', enabled: false }, { scene: 'c.js' }] }, ['a.js', 'b.js', 'c.js']);
  pl.start();
  timers.fire();
  timers.fire();
  assert.deepEqual(names(), ['a.js', 'c.js', 'a.js']);
});

test('next: passa subito alla voce successiva', () => {
  const { pl, timers, names } = setup({}, ['a.js', 'b.js']);
  pl.start();
  pl.next();
  assert.deepEqual(names(), ['a.js', 'b.js']);
  assert.equal(timers.pending(), 1);
});

test('show: una scena per la durata della sua voce, poi la voce dopo quella in corso', () => {
  const { pl, sent, timers, names } = setup(
    { items: [{ scene: 'a.js', minutes: 1 }, { scene: 'b.js', minutes: 2 }, { scene: 'c.js', minutes: 3, params: { k: 3 } }] },
    ['a.js', 'b.js', 'c.js'],
  );
  pl.start();
  pl.show('c.js');
  assert.deepEqual(sent.at(-1), { type: 'command', command: 'scene', name: 'c.js', params: { k: 3 } });
  assert.equal(timers.last().ms, 3 * MIN);
  assert.equal(pl.status().shown, true);
  timers.fire();
  assert.deepEqual(names(), ['a.js', 'c.js', 'b.js']);
  assert.throws(() => pl.show('x.js'), /scena non trovata: x.js/);
});

test('prova: playlist in pausa, parametri dal vivo, scade dopo 5 minuti e ripete la voce in corso', () => {
  const { pl, sent, timers } = setup({ items: [{ scene: 'a.js', minutes: 2, params: { k: 1 } }, { scene: 'b.js' }] }, ['a.js', 'b.js']);
  pl.start();
  pl.trial('b.js', { k: 2 });
  assert.deepEqual(sent.at(-1), { type: 'command', command: 'scene', name: 'b.js', params: { k: 2 } });
  assert.equal(timers.pending(), 1);
  assert.equal(timers.last().ms, 5 * MIN);
  pl.trial('b.js', { k: 3 });
  assert.deepEqual(sent.at(-1), { type: 'command', command: 'params', params: { k: 3 } });
  assert.equal(timers.pending(), 1);
  assert.deepEqual(pl.current(), { name: 'b.js', params: { k: 3 } });
  assert.deepEqual(pl.status().trial, { scene: 'b.js', params: { k: 3 }, endsAt: new Date(5 * MIN).toISOString() });
  const before = sent.length;
  pl.next();
  assert.equal(sent.length, before);
  timers.fire();
  assert.deepEqual(sent.at(-1), { type: 'command', command: 'scene', name: 'a.js', params: { k: 1 } });
  assert.equal(pl.status().trial, null);
  assert.equal(timers.last().ms, 2 * MIN);
});

test('endTrial termina subito; prova su una scena che non c\'è: errore', () => {
  const { pl, sent, timers } = setup({}, ['a.js', 'b.js']);
  pl.start();
  pl.trial('b.js', {});
  assert.equal(pl.endTrial(), true);
  assert.equal(pl.endTrial(), false);
  assert.equal(sent.at(-1).name, 'a.js');
  assert.equal(timers.pending(), 1);
  assert.throws(() => pl.trial('x.js', {}), /scena non trovata/);
});

test('setConfig: nuova playlist; parametri cambiati della voce in corso inviati subito', () => {
  const { pl, sent } = setup({ items: [{ scene: 'a.js', params: { k: 1 } }, { scene: 'b.js' }] }, ['a.js', 'b.js']);
  pl.start();
  pl.setConfig(resolvePlaylist({ items: [{ scene: 'a.js', params: { k: 5 } }, { scene: 'b.js' }] }));
  assert.deepEqual(sent.at(-1), { type: 'command', command: 'scene', name: 'a.js', params: { k: 5 } });
  const before = sent.length;
  pl.setConfig(resolvePlaylist({ items: [{ scene: 'a.js', params: { k: 5 } }, { scene: 'b.js', minutes: 9 }] }));
  assert.equal(sent.length, before); // voce in corso uguale: niente da mandare
  pl.setConfig(resolvePlaylist({ items: [{ scene: 'b.js' }] }));
  assert.equal(sent.at(-1).name, 'b.js');
});

test('stop cancella anche la prova', () => {
  const { pl, timers } = setup({}, ['a.js']);
  pl.start();
  pl.trial('a.js', {});
  pl.stop();
  assert.equal(timers.pending(), 0);
  assert.equal(pl.status().trial, null);
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/scheduler/playlist.test.js`
Expected: FAIL (`next`, `show`, `trial`… non definite; `status()` senza i campi nuovi).

- [ ] **Step 3: Implementa** — sostituisci tutto `server/scheduler/playlist.js`:

```js
const MIN = 60 * 1000;
export const TRIAL_MS = 5 * MIN;

export function resolvePlaylist(raw = {}) {
  const defaultMinutes = raw.defaultMinutes ?? 5;
  if (!Number.isFinite(defaultMinutes) || defaultMinutes <= 0) throw new Error('playlist: defaultMinutes deve essere maggiore di 0');
  const items = raw.items ?? [];
  if (!Array.isArray(items)) throw new Error('playlist: items deve essere una lista');
  return {
    defaultMinutes,
    items: items.map((it, i) => {
      const where = `playlist: voce ${i + 1}`;
      if (typeof it?.scene !== 'string' || !it.scene.endsWith('.js')) throw new Error(`${where}: scene deve essere il nome di un file .js`);
      const minutes = it.minutes ?? defaultMinutes;
      if (!Number.isFinite(minutes) || minutes <= 0) throw new Error(`${where}: minutes deve essere maggiore di 0`);
      const params = it.params ?? {};
      if (typeof params !== 'object' || params === null || Array.isArray(params)) throw new Error(`${where}: params deve essere un oggetto`);
      const enabled = it.enabled ?? true;
      if (typeof enabled !== 'boolean') throw new Error(`${where}: enabled deve essere true o false`);
      return { scene: it.scene, minutes, params, enabled };
    }),
  };
}

const iso = (ms) => new Date(ms).toISOString();

// Fa girare le scene. A ogni cambio manda un comando scene esplicito: riabilita anche le scene
// che il renderer aveva escluso per un errore passeggero.
export function createPlaylist({
  config, listScenes, send, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout,
  log = { warn() {} }, trialMs = TRIAL_MS,
}) {
  let cfg = config;
  let current = null; // { scene, minutes, params, index, startedAt, endsAt, shown }
  let timer = null;
  let running = false;
  let trial = null; // { scene, params, touchedAt }
  let trialTimer = null;

  function available() {
    try {
      return [...listScenes()].sort();
    } catch (err) {
      log.warn(`Playlist: elenco scene non leggibile (${err.message})`);
      return [];
    }
  }

  // Voci che si possono suonare adesso; senza voci, tutte le scene in ordine alfabetico.
  function entries() {
    const files = available();
    if (cfg.items.length === 0) return files.map((scene) => ({ scene, minutes: cfg.defaultMinutes, params: {}, enabled: true }));
    return cfg.items.filter((it) => it.enabled && files.includes(it.scene));
  }

  function emit(msg) {
    try {
      send(msg);
    } catch (err) {
      log.warn(`Playlist: comando non inviato (${err.message})`);
    }
  }

  function arm(ms) {
    clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      advance();
    }, ms);
  }

  function play(list, index, { force = false } = {}) {
    const item = list[index];
    const same = current?.scene === item.scene && JSON.stringify(current.params) === JSON.stringify(item.params);
    const t = now();
    current = { scene: item.scene, minutes: item.minutes, params: item.params, index, startedAt: t, endsAt: t + item.minutes * MIN, shown: false };
    // Con una sola voce non si ricarica la stessa scena a ogni giro.
    if (force || !(same && list.length === 1)) emit({ type: 'command', command: 'scene', name: item.scene, params: item.params });
    arm(item.minutes * MIN);
  }

  function idle() {
    current = null;
    arm(MIN);
  }

  function advance() {
    if (!running || trial) return;
    const list = entries();
    if (list.length === 0) {
      if (current) log.warn('Playlist: nessuna scena disponibile');
      idle();
      return;
    }
    play(list, current ? (current.index + 1) % list.length : 0);
  }

  // Fine della prova: si ripete la voce in corso prima della prova.
  function endTrial() {
    if (!trial) return false;
    trial = null;
    clearTimer(trialTimer);
    trialTimer = null;
    if (!running) return true;
    const list = entries();
    if (list.length === 0) idle();
    else play(list, current && current.index >= 0 ? current.index % list.length : 0, { force: true });
    return true;
  }

  function requireScene(scene) {
    if (typeof scene !== 'string' || !available().includes(scene)) throw new Error(`scena non trovata: ${scene}`);
  }

  return {
    start() {
      if (running) return;
      running = true;
      advance();
    },
    stop() {
      running = false;
      clearTimer(timer);
      timer = null;
      clearTimer(trialTimer);
      trialTimer = null;
      trial = null;
      current = null;
    },
    next() {
      advance();
    },
    // Mostra una scena per la durata della sua voce, poi si riprende dalla voce dopo quella in corso.
    show(scene) {
      requireScene(scene);
      if (trial) {
        trial = null;
        clearTimer(trialTimer);
        trialTimer = null;
      }
      const item = cfg.items.find((it) => it.scene === scene);
      const minutes = item?.minutes ?? cfg.defaultMinutes;
      const params = item?.params ?? {};
      const t = now();
      current = { scene, minutes, params, index: current ? current.index : -1, startedAt: t, endsAt: t + minutes * MIN, shown: true };
      emit({ type: 'command', command: 'scene', name: scene, params });
      if (running) arm(minutes * MIN);
    },
    // Prova dal vivo: playlist in pausa; scade dopo trialMs senza modifiche.
    trial(scene, params) {
      requireScene(scene);
      const first = trial === null || trial.scene !== scene;
      trial = { scene, params, touchedAt: now() };
      clearTimer(timer);
      timer = null;
      if (first) emit({ type: 'command', command: 'scene', name: scene, params });
      else emit({ type: 'command', command: 'params', params });
      clearTimer(trialTimer);
      trialTimer = setTimer(() => {
        trialTimer = null;
        endTrial();
      }, trialMs);
    },
    endTrial,
    // Nuova playlist salvata: la voce in corso resta se c'è ancora; con parametri nuovi si rimanda.
    setConfig(next) {
      cfg = next;
      if (!running || trial) return;
      const list = entries();
      if (list.length === 0) {
        idle();
        return;
      }
      if (current && !current.shown) {
        const i = list.findIndex((it) => it.scene === current.scene);
        if (i >= 0) {
          if (JSON.stringify(list[i].params) === JSON.stringify(current.params)) {
            current.index = i;
            return;
          }
          play(list, i, { force: true });
          return;
        }
      }
      play(list, current ? Math.max(current.index, 0) % list.length : 0);
    },
    // I file di scenes/ sono cambiati: se la scena corrente non c'è più si passa subito alla successiva.
    refresh() {
      if (!running) return;
      if (trial && !available().includes(trial.scene)) endTrial();
      if (trial) return;
      const list = entries();
      if (current && !current.shown) {
        const i = list.findIndex((it) => it.scene === current.scene);
        if (i >= 0) {
          current.index = i;
          return;
        }
      }
      if (current?.shown && available().includes(current.scene)) return;
      if (list.length === 0) {
        idle();
        return;
      }
      play(list, current ? Math.max(current.index, 0) % list.length : 0);
    },
    current: () => (trial ? { name: trial.scene, params: trial.params } : current ? { name: current.scene, params: current.params } : null),
    status: () => ({
      scene: current?.scene ?? null,
      params: current?.params ?? null,
      index: current?.index ?? null,
      startedAt: current ? iso(current.startedAt) : null,
      endsAt: current ? iso(current.endsAt) : null,
      available: entries().length,
      shown: current?.shown ?? false,
      trial: trial ? { scene: trial.scene, params: trial.params, endsAt: iso(trial.touchedAt + trialMs) } : null,
    }),
  };
}
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/scheduler/playlist.test.js test/app-playlist.test.js`, poi `npm test`
Expected: PASS (i test esistenti della playlist restano verdi).

- [ ] **Step 5: Commit**

```bash
git add server/scheduler/playlist.js test/scheduler/playlist.test.js
git commit -m "Playlist: voci attivabili, prossima scena, scegli una scena, prova dal vivo che scade dopo 5 minuti

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 7: Il renderer si riconosce con un codice nell'indirizzo

**Files:**
- Modify: `server/supervisor/supervisor.js`, `server/app.js`, `renderer/main.js`, `test/supervisor/supervisor.test.js`, `test/app-supervisor.test.js`

**Interfaces:**
- Produces: `createSupervisor(…)` aggiunge `token()` → codice esadecimale di 32 caratteri dell'ultimo Chrome avviato (`null` prima dell'avvio e dopo `stop()`); l'indirizzo passato a Chrome è `url` con `?token=<codice>`. In `app.js` `rendererAllowed(req)`: `isRendererRequest(req)` e, se il supervisore è acceso, `token` della richiesta uguale a `supervisor.token()`. Il renderer si collega a `/ws?role=renderer&token=<codice>` quando l'indirizzo della pagina ha `token`.

- [ ] **Step 1: Scrivi i test che falliscono**

In `test/supervisor/supervisor.test.js`:
- nel test `'avvio: chiude Chrome orfani, segna uscita regolare, avvia con flag e indirizzo'` sostituisci `assert.equal(args.at(-1), 'http://127.0.0.1:8080/renderer/');` con `assert.match(args.at(-1), /^http:\/\/127\.0\.0\.1:8080\/renderer\/\?token=[0-9a-f]{32}$/);`;
- cerca con `grep -n "renderer/'" test/supervisor/supervisor.test.js` eventuali altre attese sull'indirizzo esatto e cambiale allo stesso modo;
- aggiungi in fondo:

```js
test('ogni avvio di Chrome ha un codice nuovo nell\'indirizzo; token() è quello in vigore', async () => {
  const h = setup();
  try {
    assert.equal(h.sup.token(), null);
    await h.sup.start();
    const first = new URL(h.children[0].args.at(-1));
    assert.equal(`${first.origin}${first.pathname}`, 'http://127.0.0.1:8080/renderer/');
    assert.match(first.searchParams.get('token'), /^[0-9a-f]{32}$/);
    assert.equal(h.sup.token(), first.searchParams.get('token'));
    await h.crash(NOON + 60 * S);
    const second = new URL(h.children[1].args.at(-1)).searchParams.get('token');
    assert.notEqual(second, first.searchParams.get('token'));
    assert.equal(h.sup.token(), second);
  } finally {
    await h.done();
  }
  assert.equal(h.sup.token(), null);
});
```

In `test/app-supervisor.test.js`, nel primo test:
- sostituisci `assert.equal(args.at(-1), \`http://127.0.0.1:${port}/renderer/\`);` con:

```js
    const target = new URL(args.at(-1));
    assert.equal(`${target.origin}${target.pathname}`, `http://127.0.0.1:${port}/renderer/`);
    const token = target.searchParams.get('token');
    assert.match(token, /^[0-9a-f]{32}$/);
```

- prima della connessione del renderer aggiungi la prova del renderer senza codice, e collega quello vero con il codice:

```js
    // Senza il codice giusto il server non lo considera il renderer: heartbeat ignorati.
    const intruder = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer&token=sbagliato`);
    await new Promise((r) => intruder.once('message', r));
    intruder.send(JSON.stringify({ type: 'heartbeat', fps: 60, scene: 'barre.js', frameErrors: { count: 0 } }));
    await new Promise((r) => setTimeout(r, 100));
    const before = await (await fetch(`http://127.0.0.1:${port}/api/status`)).json();
    assert.equal(before.supervisor.lastHealthy, null);
    assert.equal(before.renderers, 0);
    intruder.close();

    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer&token=${token}`);
```

(la riga `const ws = new WebSocket(\`ws://127.0.0.1:${port}/ws?role=renderer\`);` esistente sparisce, sostituita da quest'ultima).

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/supervisor/supervisor.test.js test/app-supervisor.test.js`
Expected: FAIL (indirizzo senza `token`, `token()` non definita).

- [ ] **Step 3: Implementa**

In `server/supervisor/supervisor.js`:
1. Import: `import { randomBytes } from 'node:crypto';`
2. Dopo `const iso = …` aggiungi:

```js
// Indirizzo del renderer con il codice dell'avvio: il server accetta heartbeat e comandi solo da quel Chrome.
function withToken(url, token) {
  const u = new URL(url);
  u.searchParams.set('token', token);
  return u.toString();
}
```

3. Dopo `let nightlyDone = null;` aggiungi `let token = null; // codice dell'ultimo Chrome avviato`.
4. In `startChrome()` sostituisci `const c = launch({ binary, args: chromeArgs({ url, profileDir, debugPort, kiosk }) });` con:

```js
    token = randomBytes(16).toString('hex');
    const c = launch({ binary, args: chromeArgs({ url: withToken(url, token), profileDir, debugPort, kiosk }) });
```

5. In `stop()` dopo `stopped = true;` aggiungi `token = null;`.
6. Nell'oggetto restituito aggiungi `token: () => token,`.

In `server/app.js`, prima di `const hub = createHub({`, aggiungi:

```js
  // Con il supervisore acceso vale solo il Chrome avviato da lui (codice nell'indirizzo);
  // a supervisore spento (sviluppo) basta il renderer locale.
  function rendererAllowed(req) {
    if (!isRendererRequest(req)) return false;
    if (!supervisorConfig.value.enabled) return true;
    const token = new URL(req.url ?? '/', 'http://localhost').searchParams.get('token');
    return token !== null && token === supervisor?.token();
  }
```

e in `createHub({ … })` sostituisci `isRenderer: isRendererRequest,` con `isRenderer: rendererAllowed,`.

In `renderer/main.js`, dopo `const query = new URLSearchParams(location.search);` aggiungi `const token = query.get('token'); // codice dato dal supervisore a questo Chrome` e in `connect()` sostituisci l'indirizzo del WebSocket con:

```js
  const auth = token ? `&token=${encodeURIComponent(token)}` : '';
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=renderer${auth}`);
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/supervisor/supervisor.test.js test/app-supervisor.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/supervisor/supervisor.js server/app.js renderer/main.js test/supervisor/supervisor.test.js test/app-supervisor.test.js
git commit -m "Renderer riconosciuto da un codice dato dal supervisore a ogni avvio di Chrome

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 8: Password e sessioni

**Files:**
- Create: `server/panel/auth.js`, `server/tools/password.js`
- Modify: `package.json` (script `password`), `.gitignore`
- Test: `test/panel/auth.test.js`, `test/tools/password.test.js`

**Interfaces:**
- Consumes: `writeJsonAtomic` (Task 2).
- Produces: `MIN_PASSWORD` (10); `hashPassword(password)` → `Promise<'scrypt$N$r$p$sale$chiave'>` (lancia se più corta di 10); `verifyPassword(password, stored)` → `Promise<boolean>` (mai lancia); `readAdmin(file)` → `{ hash, updatedAt } | null`; `writeAdmin(file, password, now = Date.now())` (permessi 0600); `createSessions({ file, now, ttlMs = 30 giorni, log })` → `{ create() → token, check(token) → chiave | null (rinnova, al più una scrittura all'ora), destroy(token), destroyAllExcept(chiave | null) }` (nel file solo l'impronta SHA-256 → scadenza in ms); `createLimiter({ now, max = 5, lockMs = 5 min })` → `{ lockedUntil() → ms | null, fail() → true se ha appena bloccato, success() }`. `npm run password` legge la password due volte (senza eco da terminale; da stdin se non è un terminale) e la salva in `SCULTURA_ADMIN` o `config/admin.json`.

- [ ] **Step 1: Scrivi i test che falliscono**

`test/panel/auth.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  hashPassword, verifyPassword, readAdmin, writeAdmin, createSessions, createLimiter, MIN_PASSWORD,
} from '../../server/panel/auth.js';

const DAY = 24 * 3600 * 1000;

test('password: scrypt, verifica giusta e sbagliata, formati rotti, minimo 10 caratteri', async () => {
  const hash = await hashPassword('una-password-lunga');
  assert.match(hash, /^scrypt\$\d+\$\d+\$\d+\$[^$]+\$[^$]+$/);
  assert.notEqual(hash, await hashPassword('una-password-lunga')); // sale diverso
  assert.equal(await verifyPassword('una-password-lunga', hash), true);
  assert.equal(await verifyPassword('un-altra-password', hash), false);
  assert.equal(await verifyPassword('una-password-lunga', 'rotto'), false);
  assert.equal(await verifyPassword(undefined, hash), false);
  await assert.rejects(hashPassword('corta'), new RegExp(`almeno ${MIN_PASSWORD}`));
});

test('admin.json: scritto con permessi 0600, letto; assente o rotto → null', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'auth-'));
  try {
    const file = join(dir, 'admin.json');
    assert.equal(readAdmin(file), null);
    await writeAdmin(file, 'password-di-prova', Date.parse('2026-10-25T10:00:00Z'));
    const admin = readAdmin(file);
    assert.equal(admin.updatedAt, '2026-10-25T10:00:00.000Z');
    assert.equal(await verifyPassword('password-di-prova', admin.hash), true);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.doesNotMatch(readFileSync(file, 'utf8'), /password-di-prova/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sessioni: create, check con rinnovo, scadenza, destroy; nel file solo le impronte', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sess-'));
  try {
    const file = join(dir, 'sessions.json');
    let t = 0;
    const s = createSessions({ file, now: () => t });
    const token = s.create();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    const key = s.check(token);
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.doesNotMatch(readFileSync(file, 'utf8'), new RegExp(token));
    assert.equal(s.check('inventato-inventato-inventato'), null);
    t = 29 * DAY;
    assert.equal(s.check(token), key); // rinnovata: altri 30 giorni da adesso
    t = 58 * DAY;
    assert.equal(createSessions({ file, now: () => t }).check(token), key); // sopravvive al riavvio
    t = 89 * DAY;
    assert.equal(s.check(token), null); // scaduta
    const other = s.create();
    s.destroy(other);
    assert.equal(s.check(other), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('destroyAllExcept: resta solo la sessione indicata', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sess-'));
  try {
    const s = createSessions({ file: join(dir, 'sessions.json'), now: () => 0 });
    const a = s.create();
    const b = s.create();
    s.destroyAllExcept(s.check(a));
    assert.ok(s.check(a));
    assert.equal(s.check(b), null);
    s.destroyAllExcept(null);
    assert.equal(s.check(a), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('limiter: al quinto errore blocca per 5 minuti, poi si riprova; un successo azzera', () => {
  let t = 0;
  const l = createLimiter({ now: () => t });
  for (let i = 0; i < 4; i++) assert.equal(l.fail(), false);
  l.success();
  for (let i = 0; i < 4; i++) assert.equal(l.fail(), false);
  assert.equal(l.lockedUntil(), null);
  assert.equal(l.fail(), true);
  assert.equal(l.lockedUntil(), 5 * 60 * 1000);
  t = 5 * 60 * 1000;
  assert.equal(l.lockedUntil(), null);
});
```

`test/tools/password.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAdmin, verifyPassword } from '../../server/panel/auth.js';

const tool = fileURLToPath(new URL('../../server/tools/password.js', import.meta.url));
const run = (file, input) => spawnSync(process.execPath, [tool], { input, env: { ...process.env, SCULTURA_ADMIN: file }, encoding: 'utf8' });

test('npm run password: salva la password se è ripetuta uguale', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pwd-'));
  try {
    const file = join(dir, 'admin.json');
    const ok = run(file, 'password-nuova-1\npassword-nuova-1\n');
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(await verifyPassword('password-nuova-1', readAdmin(file).hash), true);
    const diff = run(file, 'password-nuova-2\naltra-password-2\n');
    assert.equal(diff.status, 1);
    assert.match(diff.stderr, /non coincidono/);
    const short = run(file, 'corta\ncorta\n');
    assert.equal(short.status, 1);
    assert.match(short.stderr, /almeno 10/);
    assert.equal(await verifyPassword('password-nuova-1', readAdmin(file).hash), true); // la vecchia resta
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/panel/auth.test.js test/tools/password.test.js`
Expected: FAIL con `ERR_MODULE_NOT_FOUND`.

- [ ] **Step 3: Implementa**

`server/panel/auth.js`:

```js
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
  const key = await scrypt(password, salt, KEY_BYTES, { N, r: R, p: P });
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
  try {
    const key = await scrypt(password, salt, expected.length, { N: n, r, p, maxmem: 64 * 1024 * 1024 });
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
    destroy(token) {
      if (typeof token !== 'string') return;
      delete sessions[digest(token)];
      save();
    },
    destroyAllExcept(key) {
      sessions = key && sessions[key] ? { [key]: sessions[key] } : {};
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
```

`server/tools/password.js`:

```js
// Imposta o reimposta la password del pannello: npm run password
// La scrive (come impronta scrypt) in config/admin.json, o nel file indicato da SCULTURA_ADMIN.
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { writeAdmin, MIN_PASSWORD } from '../panel/auth.js';

const file = process.env.SCULTURA_ADMIN ?? fileURLToPath(new URL('../../config/admin.json', import.meta.url));
const tty = process.stdin.isTTY === true;
const rl = createInterface({ input: process.stdin, terminal: false });
const lines = rl[Symbol.asyncIterator]();

// Da terminale la password non si vede mentre si scrive.
async function ask(prompt) {
  if (tty) {
    process.stdout.write(prompt);
    spawnSync('stty', ['-echo'], { stdio: 'inherit' });
  }
  try {
    const { value, done } = await lines.next();
    if (done) throw new Error('nessuna password ricevuta');
    return value;
  } finally {
    if (tty) {
      spawnSync('stty', ['echo'], { stdio: 'inherit' });
      process.stdout.write('\n');
    }
  }
}

try {
  const first = await ask(`Nuova password del pannello (almeno ${MIN_PASSWORD} caratteri): `);
  const second = await ask('Ripetila: ');
  if (first !== second) throw new Error('le due password non coincidono');
  await writeAdmin(file, first);
  rl.close();
  console.log(`Password salvata in ${file}.`);
} catch (err) {
  rl.close();
  console.error(`Password non salvata: ${err.message}`);
  process.exit(1);
}
```

In `package.json`, negli `scripts` dopo `"cmd:dev"` aggiungi `"password": "node server/tools/password.js",`. In `.gitignore` aggiungi una riga `config/admin.json`.

- [ ] **Step 4: Esegui i test**

Run: `node --test test/panel/auth.test.js test/tools/password.test.js`, poi `npm test`
Expected: PASS. Controllo: `git check-ignore config/admin.json` stampa il percorso.

- [ ] **Step 5: Commit**

```bash
git add server/panel/auth.js server/tools/password.js package.json .gitignore test/panel/auth.test.js test/tools/password.test.js
git commit -m "Password del pannello (scrypt) con npm run password, sessioni di 30 giorni, blocco dopo 5 errori

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 9: API del pannello: accesso, stato, protezione delle letture

**Files:**
- Create: `server/http.js`, `server/panel/routes.js`, `test/helpers/panel-app.js`
- Modify: `server/app.js`, `server/hub.js`
- Test: `test/panel/routes.test.js`, `test/app-panel.test.js`, `test/hub.test.js`

**Interfaces:**
- Consumes: `readAdmin`, `verifyPassword`, `writeAdmin`, `createSessions`, `createLimiter`, `MIN_PASSWORD` (Task 8); `opera.status()`, `opera.schedule()` (Task 3); `dayView` (Task 1); `sceneCatalog()` (Task 5).
- Produces:
  - `server/http.js`: `HttpError(status, message)`; `readBody(req, limit = 64 KB)`; `readJson(req, limit)` → oggetto (415 se non `application/json`, 413 se troppo grande, 400 se non è un oggetto JSON); `sendJson(res, status, body, headers = {})` (con `cache-control: no-store`).
  - `server/panel/routes.js`: `resolvePanelConfig(raw = {})` → `{ secureCookies }`; `sessionToken(req)` (cookie `scultura_session`); `sameOrigin(req)`; `createPanelRoutes({ adminFile, sessions, limiter, secureCookies, actions = {}, getState, getThumbnail, now, log })` → `{ handle(req, res, pathname) → Promise<boolean> }`. Percorsi: `GET /api/panel/auth`, `POST /api/panel/login`, `POST /api/panel/logout`, `POST /api/panel/password`, `GET /api/panel/state`, `GET /api/panel/thumbnail`; azioni (`POST`/`PUT` con corpo JSON) smistate su `actions`: `operaOff()`, `operaOn()`, `brightness(value)`, `sceneNext()`, `sceneShow(scene)`, `trial(scene, params, key)`, `trialEnd()`, `testPattern({ source, pattern })`, `savePlaylist(raw)`, `saveSchedule(raw)`; un'azione assente → 404.
  - `server/app.js`: export `canReadInternals(req, sessions)`; opzioni `adminFile = 'admin.json'`, `panelFile = 'panel.json'`; `panelState()` (forma sotto); `/api/data`, `/api/status`, `/api/scenes`, `/api/thumbnail` → 401 se non da questo computer e senza sessione.
  - `server/hub.js`: opzione `canRead = () => true`; un client che non è il renderer e non è ammesso viene chiuso con 1008.
  - `test/helpers/panel-app.js`: `PASSWORD`, `until(fn, ms)`, `call(port, method, path, { body, cookie, origin, type })` → `{ status, headers, json, text }`, `withPanelApp(options, fn)`; `fn` riceve `{ port, root, configDir, login() → cookie, renderer() → { ws, received, commands() }, call(method, path, opts) }`.
  - Forma di `panelState()`: `{ generatedAt, opera, today, schedule: { config, error }, playlist: { config, status, error }, scenes, renderer, thumbnailAt, vx400, soft, supervisor, sources, events }`.

- [ ] **Step 1: Scrivi i test che falliscono**

`test/helpers/panel-app.js`:

```js
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createApp } from '../../server/app.js';
import { writeAdmin } from '../../server/panel/auth.js';

export const PASSWORD = 'password-di-prova';
const quiet = { info() {}, warn() {}, error() {} };
const repo = fileURLToPath(new URL('../..', import.meta.url));

export async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('tempo scaduto');
    await new Promise((r) => setTimeout(r, 20));
  }
}

// Richiesta con Origin e cookie scelti dal test.
export function call(port, method, path, { body, cookie, origin = `http://127.0.0.1:${port}`, type = 'application/json' } = {}) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (origin) headers.origin = origin;
    if (cookie) headers.cookie = cookie;
    let data = null;
    if (body !== undefined) {
      data = typeof body === 'string' ? body : JSON.stringify(body);
      headers['content-type'] = type;
      headers['content-length'] = Buffer.byteLength(data);
    }
    const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* non JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    if (data !== null) req.write(data);
    req.end();
  });
}

export const SCENE = "export default { name: 'Prova', draw() {} };\n";

export async function withPanelApp({ scenes = {}, playlist, schedule, panel, admin = true, ...options } = {}, fn) {
  const root = mkdtempSync(join(tmpdir(), 'app-panel-'));
  const configDir = join(root, 'config');
  const scenesDir = join(root, 'scenes');
  mkdirSync(configDir);
  mkdirSync(scenesDir);
  copyFileSync(join(repo, 'config', 'metrics.json'), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources: [] }));
  if (playlist) writeFileSync(join(configDir, 'playlist.json'), JSON.stringify(playlist));
  if (schedule) writeFileSync(join(configDir, 'schedule.json'), JSON.stringify(schedule));
  if (panel) writeFileSync(join(configDir, 'panel.json'), JSON.stringify(panel));
  if (admin) await writeAdmin(join(configDir, 'admin.json'), PASSWORD);
  for (const [name, code] of Object.entries(scenes)) writeFileSync(join(scenesDir, name), code);
  const app = createApp({ configDir, dataDir: join(root, 'data'), rootDir: repo, scenesDir, port: 0, log: quiet, ...options });
  try {
    const { port } = await app.start();
    const login = async () => {
      const res = await call(port, 'POST', '/api/panel/login', { body: { password: PASSWORD } });
      if (res.status !== 200) throw new Error(`login ${res.status} ${res.text}`);
      return res.headers['set-cookie'][0].split(';')[0];
    };
    const renderer = async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
      const received = [];
      ws.on('message', (m) => received.push(JSON.parse(m)));
      await until(() => received.length > 0);
      return { ws, received, commands: () => received.filter((m) => m.type === 'command') };
    };
    await fn({ port, root, configDir, login, renderer, call: (method, path, opts) => call(port, method, path, opts) });
  } finally {
    await app.stop();
    rmSync(root, { recursive: true, force: true });
  }
}
```

`test/panel/routes.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPanelRoutes, resolvePanelConfig, sameOrigin, sessionToken } from '../../server/panel/routes.js';
import { createSessions, createLimiter, writeAdmin, readAdmin, verifyPassword } from '../../server/panel/auth.js';
import { HttpError } from '../../server/http.js';
import { call, PASSWORD } from '../helpers/panel-app.js';

async function setup({ admin = true, secureCookies = false, actions = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'routes-'));
  const adminFile = join(dir, 'admin.json');
  if (admin) await writeAdmin(adminFile, PASSWORD);
  const t = { v: Date.parse('2026-10-25T10:00:00Z') };
  const now = () => t.v;
  const logs = [];
  const sessions = createSessions({ file: join(dir, 'sessions.json'), now });
  const limiter = createLimiter({ now });
  const routes = createPanelRoutes({
    adminFile, sessions, limiter, secureCookies, actions, now,
    getState: () => ({ stato: 'ok' }),
    getThumbnail: () => Buffer.from([0xff, 0xd8]),
    log: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
  });
  const server = createServer((req, res) => {
    routes.handle(req, res, new URL(req.url, 'http://x').pathname).then((done) => {
      if (!done) {
        res.writeHead(418);
        res.end();
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const api = (method, path, opts) => call(port, method, path, opts);
  const login = async (password = PASSWORD) => {
    const res = await api('POST', '/api/panel/login', { body: { password } });
    return { res, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] ?? null };
  };
  return {
    api, login, t, logs, adminFile, sessions,
    done: async () => { await new Promise((r) => server.close(r)); rmSync(dir, { recursive: true, force: true }); },
  };
}

test('fuori dal pannello: handle restituisce false', async () => {
  const s = await setup();
  try {
    assert.equal((await s.api('GET', '/api/status')).status, 418);
  } finally {
    await s.done();
  }
});

test('senza password impostata: configured false, login 409 con le istruzioni', async () => {
  const s = await setup({ admin: false });
  try {
    assert.deepEqual((await s.api('GET', '/api/panel/auth')).json, { configured: false, loggedIn: false, lockedUntil: null });
    const { res } = await s.login();
    assert.equal(res.status, 409);
    assert.match(res.json.error, /npm run password/);
  } finally {
    await s.done();
  }
});

test('accesso: cookie HttpOnly, SameSite=Strict, 30 giorni; password sbagliata 401', async () => {
  const s = await setup();
  try {
    const bad = await s.login('sbagliata-sbagliata');
    assert.equal(bad.res.status, 401);
    assert.match(bad.res.json.error, /password sbagliata/);
    const { res, cookie } = await s.login();
    assert.equal(res.status, 200);
    const header = res.headers['set-cookie'][0];
    assert.match(header, /^scultura_session=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=2592000$/);
    assert.deepEqual((await s.api('GET', '/api/panel/auth', { cookie })).json, { configured: true, loggedIn: true, lockedUntil: null });
  } finally {
    await s.done();
  }
});

test('senza sessione: 401 su stato, miniatura e azioni; con la sessione: 200', async () => {
  const s = await setup({ actions: { operaOff: async () => ({ ok: true, fatto: 1 }) } });
  try {
    for (const [method, path] of [['GET', '/api/panel/state'], ['GET', '/api/panel/thumbnail']]) {
      assert.equal((await s.api(method, path)).status, 401, path);
    }
    assert.equal((await s.api('POST', '/api/panel/opera/off', { body: {} })).status, 401);
    const { cookie } = await s.login();
    assert.deepEqual((await s.api('GET', '/api/panel/state', { cookie })).json, { stato: 'ok' });
    const thumb = await s.api('GET', '/api/panel/thumbnail', { cookie });
    assert.equal(thumb.headers['content-type'], 'image/jpeg');
    assert.deepEqual((await s.api('POST', '/api/panel/opera/off', { cookie, body: {} })).json, { ok: true, fatto: 1 });
  } finally {
    await s.done();
  }
});

test('5 accessi sbagliati: blocco di 5 minuti per tutti (429), poi si riprova', async () => {
  const s = await setup();
  try {
    for (let i = 0; i < 5; i++) assert.equal((await s.login('sbagliata-sbagliata')).res.status, 401);
    const locked = await s.login();
    assert.equal(locked.res.status, 429);
    assert.match(locked.res.json.error, /riprova tra 5 minuti/);
    assert.match(s.logs.join(), /bloccato/);
    assert.equal((await s.api('GET', '/api/panel/auth')).json.lockedUntil, '2026-10-25T10:05:00.000Z');
    s.t.v += 5 * 60 * 1000;
    assert.equal((await s.login()).res.status, 200);
  } finally {
    await s.done();
  }
});

test('richieste che modificano da un\'altra origine o senza Origin: 403', async () => {
  const s = await setup({ actions: { operaOff: async () => ({ ok: true }) } });
  try {
    const { cookie } = await s.login();
    assert.equal((await s.api('POST', '/api/panel/login', { body: { password: PASSWORD }, origin: 'http://evil.example' })).status, 403);
    assert.equal((await s.api('POST', '/api/panel/opera/off', { cookie, body: {}, origin: 'http://evil.example' })).status, 403);
    assert.equal((await s.api('POST', '/api/panel/opera/off', { cookie, body: {}, origin: null })).status, 403);
    assert.equal((await s.api('GET', '/api/panel/state', { cookie, origin: null })).status, 200);
  } finally {
    await s.done();
  }
});

test('azioni: argomenti dal corpo e dalla sessione; azione mancante 404; corpo non JSON 415; errori con il loro codice', async () => {
  const calls = [];
  const s = await setup({
    actions: {
      brightness: async (v) => { calls.push(['brightness', v]); },
      trial: async (scene, params, key) => { calls.push(['trial', scene, params, typeof key]); return { ok: true }; },
      sceneShow: async () => { throw new HttpError(400, 'scena non trovata: x.js'); },
      sceneNext: async () => { throw new Error('rotto'); },
    },
  });
  try {
    const { cookie } = await s.login();
    assert.deepEqual((await s.api('POST', '/api/panel/brightness', { cookie, body: { value: 0.5 } })).json, { ok: true });
    await s.api('POST', '/api/panel/trial', { cookie, body: { scene: 'a.js', params: { k: 1 } } });
    assert.deepEqual(calls, [['brightness', 0.5], ['trial', 'a.js', { k: 1 }, 'string']]);
    assert.equal((await s.api('POST', '/api/panel/opera/off', { cookie, body: {} })).status, 404);
    assert.equal((await s.api('POST', '/api/panel/brightness', { cookie, body: 'value=1', type: 'application/x-www-form-urlencoded' })).status, 415);
    const show = await s.api('POST', '/api/panel/scene/show', { cookie, body: { scene: 'x.js' } });
    assert.deepEqual([show.status, show.json.error], [400, 'scena non trovata: x.js']);
    const next = await s.api('POST', '/api/panel/scene/next', { cookie, body: {} });
    assert.deepEqual([next.status, next.json.error], [500, 'errore interno']);
    assert.match(s.logs.join(), /rotto/);
  } finally {
    await s.done();
  }
});

test('logout chiude la sessione; il cambio password chiude le altre sessioni', async () => {
  const s = await setup();
  try {
    const a = (await s.login()).cookie;
    const b = (await s.login()).cookie;
    const wrong = await s.api('POST', '/api/panel/password', { cookie: a, body: { current: 'sbagliata-sbagliata', next: 'nuova-password-1' } });
    assert.equal(wrong.status, 400);
    const short = await s.api('POST', '/api/panel/password', { cookie: a, body: { current: PASSWORD, next: 'corta' } });
    assert.match(short.json.error, /almeno 10/);
    assert.equal((await s.api('POST', '/api/panel/password', { cookie: a, body: { current: PASSWORD, next: 'nuova-password-1' } })).status, 200);
    assert.equal(await verifyPassword('nuova-password-1', readAdmin(s.adminFile).hash), true);
    assert.equal((await s.api('GET', '/api/panel/state', { cookie: b })).status, 401);
    assert.equal((await s.api('GET', '/api/panel/state', { cookie: a })).status, 200);
    const out = await s.api('POST', '/api/panel/logout', { cookie: a, body: {} });
    assert.match(out.headers['set-cookie'][0], /^scultura_session=; .*Max-Age=0/);
    assert.equal((await s.api('GET', '/api/panel/state', { cookie: a })).status, 401);
  } finally {
    await s.done();
  }
});

test('secureCookies: cookie con Secure; resolvePanelConfig; sameOrigin; sessionToken', async () => {
  const s = await setup({ secureCookies: true });
  try {
    assert.match((await s.login()).res.headers['set-cookie'][0], /; Secure$/);
  } finally {
    await s.done();
  }
  assert.deepEqual(resolvePanelConfig({}), { secureCookies: false });
  assert.throws(() => resolvePanelConfig({ secureCookies: 'sì' }), /secureCookies/);
  const req = (origin, host = 'scultura.local:8080') => ({ headers: { origin, host } });
  assert.equal(sameOrigin(req('http://scultura.local:8080')), true);
  assert.equal(sameOrigin(req('https://scultura.local:8080')), true);
  assert.equal(sameOrigin(req('http://altro:8080')), false);
  assert.equal(sameOrigin(req(undefined)), false);
  assert.equal(sessionToken({ headers: { cookie: 'a=1; scultura_session=xyz=; b=2' } }), 'xyz=');
  assert.equal(sessionToken({ headers: {} }), null);
});
```

`test/app-panel.test.js`:

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canReadInternals } from '../server/app.js';
import { withPanelApp, SCENE } from './helpers/panel-app.js';

test('pannello nel server: stato completo solo con la sessione', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE } }, async ({ call, login }) => {
    assert.equal((await call('GET', '/api/panel/state')).status, 401);
    const cookie = await login();
    const { status, json } = await call('GET', '/api/panel/state', { cookie });
    assert.equal(status, 200);
    for (const k of ['generatedAt', 'opera', 'today', 'schedule', 'playlist', 'scenes', 'renderer', 'thumbnailAt', 'vx400', 'soft', 'supervisor', 'sources', 'events']) {
      assert.ok(k in json, k);
    }
    assert.equal(json.opera.on, true);
    assert.equal(json.today.program, 'Normale');
    assert.equal(json.schedule.config.default, 'Normale');
    assert.deepEqual(json.scenes.map((s) => s.file), ['a.js']);
    assert.equal(json.playlist.status.scene, 'a.js');
  });
});

test('canReadInternals: da questo computer sì; da fuori solo con una sessione valida', () => {
  const sessions = { check: (t) => (t === 'buona' ? 'k' : null) };
  const req = (address, cookie) => ({ socket: { remoteAddress: address }, headers: cookie ? { cookie } : {} });
  assert.equal(canReadInternals(req('127.0.0.1'), sessions), true);
  assert.equal(canReadInternals(req('::1'), sessions), true);
  assert.equal(canReadInternals(req('192.168.1.20'), sessions), false);
  assert.equal(canReadInternals(req('192.168.1.20', 'scultura_session=buona'), sessions), true);
  assert.equal(canReadInternals(req('192.168.1.20', 'scultura_session=altra'), sessions), false);
});
```

In `test/hub.test.js` aggiungi:

```js
test('client non ammesso (canRead false): chiuso con 1008; il renderer resta ammesso', async () => {
  const h = await setup({ getSnapshot: () => ({ readings: [] }), canRead: () => false, isRenderer: (req) => req.url.includes('role=renderer') });
  try {
    const ws = new WebSocket(h.url);
    const code = await new Promise((resolve) => ws.once('close', (c) => resolve(c)));
    assert.equal(code, 1008);
    const r = new WebSocket(`${h.url}?role=renderer`);
    assert.equal((await nextMessage(r)).type, 'snapshot');
    r.close();
  } finally {
    await h.stop();
  }
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/panel/routes.test.js test/app-panel.test.js test/hub.test.js`
Expected: FAIL (moduli mancanti, `canReadInternals` non esportata, `canRead` ignorata).

- [ ] **Step 3: Implementa**

`server/http.js`:

```js
// Utilità HTTP condivise dal server e dalle API del pannello.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('corpo troppo grande'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Corpo JSON di una richiesta: deve essere un oggetto.
export async function readJson(req, limit) {
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
    throw new HttpError(415, 'serve content-type application/json');
  }
  let text;
  try {
    text = await readBody(req, limit);
  } catch (err) {
    throw new HttpError(413, err.message);
  }
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new HttpError(400, 'JSON non valido');
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new HttpError(400, 'serve un oggetto JSON');
  return value;
}

export function sendJson(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}
```

`server/panel/routes.js`:

```js
import { readAdmin, verifyPassword, writeAdmin, MIN_PASSWORD } from './auth.js';
import { HttpError, readJson, sendJson } from '../http.js';

const COOKIE = 'scultura_session';
const MAX_AGE_S = 30 * 24 * 3600;
const BODY_LIMIT = 256 * 1024;

export function resolvePanelConfig(raw = {}) {
  const c = { secureCookies: false, ...raw };
  if (typeof c.secureCookies !== 'boolean') throw new Error('pannello: secureCookies deve essere true o false');
  return { secureCookies: c.secureCookies };
}

export function sessionToken(req) {
  const header = req.headers?.cookie;
  if (typeof header !== 'string') return null;
  for (const part of header.split(';')) {
    const [name, ...value] = part.trim().split('=');
    if (name === COOKIE) return value.join('=');
  }
  return null;
}

// Stessa origine: la pagina del pannello servita da questo server (http in rete locale, https dietro un proxy).
export function sameOrigin(req) {
  const { origin, host } = req.headers ?? {};
  return typeof origin === 'string' && typeof host === 'string' && (origin === `http://${host}` || origin === `https://${host}`);
}

// Azioni del pannello: percorso → [nome dell'azione, argomenti dal corpo JSON e dalla sessione].
const ACTIONS = {
  'POST /api/panel/opera/off': ['operaOff', () => []],
  'POST /api/panel/opera/on': ['operaOn', () => []],
  'POST /api/panel/brightness': ['brightness', (b) => [b.value]],
  'POST /api/panel/scene/next': ['sceneNext', () => []],
  'POST /api/panel/scene/show': ['sceneShow', (b) => [b.scene]],
  'POST /api/panel/trial': ['trial', (b, key) => [b.scene, b.params, key]],
  'POST /api/panel/trial/end': ['trialEnd', () => []],
  'POST /api/panel/test-pattern': ['testPattern', (b) => [{ source: b.source, pattern: b.pattern }]],
  'PUT /api/panel/playlist': ['savePlaylist', (b) => [b]],
  'PUT /api/panel/schedule': ['saveSchedule', (b) => [b]],
};

export function createPanelRoutes({
  adminFile, sessions, limiter, secureCookies = false, actions = {}, getState, getThumbnail = () => null,
  now = () => Date.now(), log = { info() {}, warn() {} },
}) {
  const cookie = (value, maxAge) => `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;

  async function login(req, res) {
    const locked = limiter.lockedUntil();
    if (locked) throw new HttpError(429, `troppi tentativi sbagliati: riprova tra ${Math.ceil((locked - now()) / 60000)} minuti`);
    const admin = readAdmin(adminFile);
    if (!admin) throw new HttpError(409, 'password non impostata: sul Mac esegui npm run password');
    const { password } = await readJson(req);
    if (!(await verifyPassword(password, admin.hash))) {
      if (limiter.fail()) log.warn('Pannello: troppi accessi sbagliati, accesso bloccato per 5 minuti');
      throw new HttpError(401, 'password sbagliata');
    }
    limiter.success();
    log.info('Pannello: accesso');
    sendJson(res, 200, { ok: true }, { 'set-cookie': cookie(sessions.create(), MAX_AGE_S) });
  }

  async function changePassword(req, res, key) {
    const { current, next } = await readJson(req);
    const admin = readAdmin(adminFile);
    if (!admin || !(await verifyPassword(current, admin.hash))) throw new HttpError(400, 'la password attuale non è giusta');
    if (typeof next !== 'string' || next.length < MIN_PASSWORD) {
      throw new HttpError(400, `la nuova password deve avere almeno ${MIN_PASSWORD} caratteri`);
    }
    await writeAdmin(adminFile, next, now());
    sessions.destroyAllExcept(key);
    log.info('Pannello: password cambiata, chiuse le altre sessioni');
    sendJson(res, 200, { ok: true });
  }

  async function route(req, res, pathname) {
    const name = `${req.method} ${pathname}`;
    // Un'altra pagina web aperta nel browser non deve poter comandare l'opera.
    if (req.method !== 'GET' && !sameOrigin(req)) throw new HttpError(403, 'richiesta da un\'altra pagina: non permessa');
    if (name === 'GET /api/panel/auth') {
      const locked = limiter.lockedUntil();
      return sendJson(res, 200, {
        configured: readAdmin(adminFile) !== null,
        loggedIn: sessions.check(sessionToken(req)) !== null,
        lockedUntil: locked ? new Date(locked).toISOString() : null,
      });
    }
    if (name === 'POST /api/panel/login') return login(req, res);
    const token = sessionToken(req);
    const key = sessions.check(token);
    if (key === null) throw new HttpError(401, 'accesso richiesto');
    if (name === 'POST /api/panel/logout') {
      sessions.destroy(token);
      return sendJson(res, 200, { ok: true }, { 'set-cookie': cookie('', 0) });
    }
    if (name === 'POST /api/panel/password') return changePassword(req, res, key);
    if (name === 'GET /api/panel/state') return sendJson(res, 200, getState());
    if (name === 'GET /api/panel/thumbnail') {
      const jpeg = getThumbnail();
      if (!jpeg) throw new HttpError(404, 'nessuna miniatura');
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' });
      return res.end(jpeg);
    }
    const action = ACTIONS[name];
    if (!action || typeof actions[action[0]] !== 'function') throw new HttpError(404, 'non trovato');
    const body = await readJson(req, BODY_LIMIT);
    const result = await actions[action[0]](...action[1](body, key));
    return sendJson(res, 200, result ?? { ok: true });
  }

  return {
    // true se la richiesta era per il pannello (e ha avuto risposta).
    async handle(req, res, pathname) {
      if (!pathname.startsWith('/api/panel/')) return false;
      try {
        await route(req, res, pathname);
      } catch (err) {
        if (err instanceof HttpError) sendJson(res, err.status, { error: err.message });
        else {
          log.warn(`Pannello ${req.method} ${pathname}: ${err.message}`);
          sendJson(res, 500, { error: 'errore interno' });
        }
      }
      return true;
    },
  };
}
```

In `server/hub.js`: aggiungi `canRead = () => true` alle opzioni di `createHub`; subito dopo il blocco `try { renderer = isRenderer(req) === true; } catch …` aggiungi:

```js
    // Gli altri client leggono soltanto, e solo se ammessi (da questo computer o con la sessione del pannello).
    if (!renderer) {
      let allowed = false;
      try {
        allowed = canRead(req) === true;
      } catch (err) {
        log.warn(`Controllo dell'accesso non riuscito: ${err.message}`);
      }
      if (!allowed) {
        ws.close(1008, 'accesso richiesto');
        return;
      }
    }
```

In `server/app.js`:

1. Import: rimuovi la funzione locale `readBody` (righe `function readBody(req, limit = 64 * 1024) { … }`) e aggiungi:

```js
import { readBody } from './http.js';
import { createSessions, createLimiter } from './panel/auth.js';
import { createPanelRoutes, resolvePanelConfig, sessionToken } from './panel/routes.js';
import { dayView } from './scheduler/schedule.js';
```

(se `resolveSchedule` è già importato da `./scheduler/schedule.js`, aggiungi `dayView` a quell'import invece di una riga nuova).

2. Dopo `isRendererRequest` aggiungi:

```js
// Letture interne (dati, stato, miniatura, WebSocket in lettura): da questo computer o con la sessione del pannello.
export function canReadInternals(req, sessions) {
  return isLocalAddress(req.socket?.remoteAddress) || sessions.check(sessionToken(req)) !== null;
}
```

3. Opzioni di `createApp`: aggiungi `adminFile = 'admin.json', panelFile = 'panel.json',` (dopo `supervisorFile`…).

4. Dopo `const store = createStore(…);` aggiungi:

```js
  const sessions = createSessions({ file: join(dataDir, 'sessions.json'), now, log });
  const limiter = createLimiter({ now });
  const panelConfig = optional(panelFile, resolvePanelConfig);
```

5. Dopo `let catalog = [];` aggiungi `let thumbnailAt = null;` e in `onHeartbeat`, dopo `if (buf.length > 0 && buf.length <= 512 * 1024) thumbnail = buf;`, fai diventare il corpo dell'`if` `{ thumbnail = buf; thumbnailAt = new Date(now()).toISOString(); }`.

6. In `handle()`, subito dopo il calcolo di `pathname` e prima di `if (req.method === 'GET' && pathname === '/')`, aggiungi:

```js
    if (await panel.handle(req, res, pathname)) return;
    if (req.method === 'GET' && INTERNAL.has(pathname) && !canReadInternals(req, sessions)) return send(401, { error: 'accesso richiesto' });
```

e in cima al file, dopo `const JPEG = …`, aggiungi `const INTERNAL = new Set(['/api/data', '/api/status', '/api/scenes', '/api/thumbnail']);`.

7. In `createHub({ … })` aggiungi `canRead: (req) => canReadInternals(req, sessions),`.

8. Dopo la creazione di `supervisorConfig` e `supervisor` (`let supervisor = null;`) aggiungi:

```js
  // Tutto quello che serve alle schede del pannello (spec del pannello §5).
  function panelState() {
    return {
      generatedAt: new Date(now()).toISOString(),
      opera: opera.status(),
      today: dayView(opera.schedule(), now()),
      schedule: { config: opera.schedule(), error: schedule.error },
      playlist: { config: playlistConfig.value, status: playlist.status(), error: playlistConfig.error },
      scenes: sceneCatalog(),
      renderer,
      thumbnailAt,
      vx400: vx400 ? vx400.status() : vx400Error ? { enabled: false, error: vx400Error } : { enabled: false },
      soft: display.soft(),
      supervisor: supervisor ? supervisor.status() : { enabled: false, error: supervisorConfig.error },
      sources: statuses(),
      events: typeof log.events === 'function' ? log.events() : [],
    };
  }

  const actions = {}; // azioni del pannello (task successivi)
  const panel = createPanelRoutes({
    adminFile: resolvePath(configDir, adminFile),
    sessions,
    limiter,
    secureCookies: panelConfig.value.secureCookies,
    actions,
    getState: panelState,
    getThumbnail: () => thumbnail,
    now,
    log,
  });
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/panel/routes.test.js test/app-panel.test.js test/hub.test.js`, poi `npm test`
Expected: PASS (i test esistenti chiamano le API da 127.0.0.1 e restano verdi).

- [ ] **Step 5: Commit**

```bash
git add server/http.js server/panel/routes.js server/app.js server/hub.js test/helpers/panel-app.js test/panel/routes.test.js test/app-panel.test.js test/hub.test.js
git commit -m "API del pannello: accesso con password, stato completo, stessa origine; letture interne solo da qui o con la sessione

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 10: API del pannello: comandi

**Files:**
- Modify: `server/app.js`
- Test: `test/app-panel.test.js`

**Interfaces:**
- Consumes: `opera.setOff`, `opera.setBrightness`, `opera.status` (Task 3); `playlist.next`, `show`, `trial`, `endTrial`, `status` (Task 6); `resolveParams` (Task 4); `patterns` da `renderer/testpatterns.js`; `HttpError` (Task 9); `vx400.testPattern`, `vx400.setMode` (piano 3).
- Produces: azioni `operaOff`, `operaOn` → `{ ok, applied, opera }`; `brightness(value)` (0–1 o `null`) → `{ ok, applied, opera }`; `sceneNext`, `sceneShow(scene)`, `trial(scene, params, key)`, `trialEnd` → `{ ok, playlist }`; `testPattern({ source: 'app' | 'vx400', pattern })` → `{ ok, applied? }`. In `app.js`: `let trialOwner` (sessione che ha avviato la prova) e `cleanParams(scene, params)` (validati sul catalogo se la scena c'è, altrimenti l'oggetto com'è o `{}`). `panelState()` aggiunge `patterns: { app: [nomi], vx400: boolean }`.

- [ ] **Step 1: Scrivi i test che falliscono** — aggiungi a `test/app-panel.test.js` (e all'import `until` dall'helper):

```js
const SCENE_PARAMS = "export default { name: 'B', params: { s: { min: 0, max: 1, default: 0.5 } }, draw() {} };\n";

test('spegni e riaccendi; luminosità a mano e ritorno agli orari; valori sbagliati 400', async () => {
  await withPanelApp({}, async ({ call, login }) => {
    const cookie = await login();
    const off = await call('POST', '/api/panel/opera/off', { cookie, body: {} });
    assert.equal(off.status, 200);
    assert.equal(off.json.opera.on, false);
    assert.equal(off.json.opera.origin, 'manual-off');
    assert.equal((await call('GET', '/api/status')).json.display.blackout, true);
    assert.equal((await call('POST', '/api/panel/opera/on', { cookie, body: {} })).json.opera.on, true);
    const b = await call('POST', '/api/panel/brightness', { cookie, body: { value: 0.4 } });
    assert.deepEqual([b.json.opera.origin, b.json.opera.brightness], ['manual-brightness', 0.4]);
    assert.equal((await call('POST', '/api/panel/brightness', { cookie, body: { value: null } })).json.opera.origin, 'program');
    for (const value of [2, -1, 'tanta', undefined]) {
      assert.equal((await call('POST', '/api/panel/brightness', { cookie, body: { value } })).status, 400, String(value));
    }
  });
});

test('prossima scena e scegli: comandi al renderer; scena inesistente 400', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE, 'c.js': SCENE } }, async ({ call, login, renderer }) => {
    const r = await renderer();
    const cookie = await login();
    await call('POST', '/api/panel/scene/next', { cookie, body: {} });
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'b.js'));
    const show = await call('POST', '/api/panel/scene/show', { cookie, body: { scene: 'c.js' } });
    assert.equal(show.json.playlist.shown, true);
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'c.js'));
    const bad = await call('POST', '/api/panel/scene/show', { cookie, body: { scene: 'x.js' } });
    assert.deepEqual([bad.status, bad.json.error], [400, 'scena non trovata: x.js']);
    r.ws.close();
  });
});

test('prova dal vivo: parametri validati sul catalogo, aggiornati dal vivo, fine prova', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE_PARAMS } }, async ({ call, login, renderer }) => {
    const r = await renderer();
    r.ws.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'b.js', name: 'B', params: { s: { min: 0, max: 1, default: 0.5 } } }] }));
    const cookie = await login();
    await until(async () => (await call('GET', '/api/panel/state', { cookie })).json.scenes[1].name === 'B');
    await call('POST', '/api/panel/trial', { cookie, body: { scene: 'b.js', params: { s: 5, x: 1 } } });
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'b.js' && m.params.s === 1 && !('x' in m.params)));
    const again = await call('POST', '/api/panel/trial', { cookie, body: { scene: 'b.js', params: { s: 0.2 } } });
    assert.equal(again.json.playlist.trial.scene, 'b.js');
    await until(() => r.commands().some((m) => m.command === 'params' && m.params.s === 0.2));
    await call('POST', '/api/panel/trial/end', { cookie, body: {} });
    await until(() => r.commands().at(-1).command === 'scene' && r.commands().at(-1).name === 'a.js');
    assert.equal((await call('GET', '/api/panel/state', { cookie })).json.playlist.status.trial, null);
    r.ws.close();
  });
});

test('pattern di test: app al renderer; VX400 non configurato 400; valori sbagliati 400', async () => {
  await withPanelApp({}, async ({ call, login, renderer }) => {
    const r = await renderer();
    const cookie = await login();
    const { json: state } = await call('GET', '/api/panel/state', { cookie });
    assert.ok(state.patterns.app.includes('columns'));
    assert.equal(state.patterns.vx400, false);
    assert.equal((await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'app', pattern: 'columns' } })).status, 200);
    await until(() => r.commands().some((m) => m.command === 'testPattern' && m.name === 'columns'));
    await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'app', pattern: null } });
    await until(() => r.commands().some((m) => m.command === 'testPattern' && m.name === null));
    assert.equal((await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'app', pattern: 'boh' } })).status, 400);
    assert.match((await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'vx400', pattern: 1 } })).json.error, /VX400 non configurato/);
    assert.equal((await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'luna', pattern: 1 } })).status, 400);
    r.ws.close();
  });
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/app-panel.test.js`
Expected: FAIL (le azioni rispondono 404; `state.patterns` assente).

- [ ] **Step 3: Implementa in `server/app.js`**

1. Import: `import { HttpError, readBody } from './http.js';` (al posto di `import { readBody } from './http.js';`), `import { resolveParams } from '../shared/params.js';`, `import { patterns } from '../renderer/testpatterns.js';`.

2. In `panelState()` aggiungi in fondo all'oggetto `patterns: { app: Object.keys(patterns), vx400: vx400 !== null },`.

3. Sostituisci `const actions = {}; // azioni del pannello (task successivi)` con:

```js
  let trialOwner = null; // sessione del pannello che ha avviato la prova dal vivo

  // Parametri validati sulla dichiarazione della scena, se il renderer l'ha mandata.
  function cleanParams(scene, params) {
    const entry = catalog.find((s) => s.file === scene);
    if (entry) return resolveParams(entry.params, params);
    return typeof params === 'object' && params !== null && !Array.isArray(params) ? params : {};
  }

  // Errore di dati (es. scena inesistente) → 400 con il messaggio.
  function asBadRequest(fn) {
    try {
      return fn();
    } catch (err) {
      throw new HttpError(400, err.message);
    }
  }

  const actions = {
    async operaOff() {
      const r = await opera.setOff(true);
      return { ok: true, applied: r.applied, opera: opera.status() };
    },
    async operaOn() {
      const r = await opera.setOff(false);
      return { ok: true, applied: r.applied, opera: opera.status() };
    },
    async brightness(value) {
      if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 1)) {
        throw new HttpError(400, 'luminosità: numero da 0 a 1, oppure null per tornare agli orari');
      }
      const r = await opera.setBrightness(value);
      return { ok: true, applied: r.applied, opera: opera.status() };
    },
    sceneNext() {
      playlist.next();
      return { ok: true, playlist: playlist.status() };
    },
    sceneShow(scene) {
      asBadRequest(() => playlist.show(scene));
      return { ok: true, playlist: playlist.status() };
    },
    trial(scene, params, key) {
      asBadRequest(() => playlist.trial(scene, cleanParams(scene, params)));
      trialOwner = key;
      return { ok: true, playlist: playlist.status() };
    },
    trialEnd() {
      playlist.endTrial();
      trialOwner = null;
      return { ok: true, playlist: playlist.status() };
    },
    async testPattern({ source, pattern }) {
      if (source === 'app') {
        if (pattern !== null && !Object.hasOwn(patterns, pattern)) {
          throw new HttpError(400, `pattern sconosciuto (${Object.keys(patterns).join(', ')})`);
        }
        hub.command({ type: 'command', command: 'testPattern', name: pattern });
        return { ok: true };
      }
      if (source === 'vx400') {
        if (!vx400) throw new HttpError(400, 'VX400 non configurato');
        // null: si torna alla modalità voluta (normale o spenta).
        if (pattern === null) return { ok: true, applied: await vx400.setMode(display.desired().blackout ? 'blackout' : 'normal') };
        if (!Number.isInteger(pattern) || pattern < 0 || pattern > 255) {
          throw new HttpError(400, 'pattern del VX400: intero da 0 a 255, oppure null');
        }
        return { ok: true, applied: await vx400.testPattern(pattern) };
      }
      throw new HttpError(400, 'source: "app" o "vx400"');
    },
  };
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/app-panel.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/app.js test/app-panel.test.js
git commit -m "API del pannello: spegni e riaccendi, luminosità, prossima scena, scegli, prova dal vivo, pattern di test

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 11: API del pannello: salvare playlist e orari

**Files:**
- Modify: `server/app.js`
- Test: `test/app-panel.test.js`

**Interfaces:**
- Consumes: `resolvePlaylist`, `playlist.setConfig` (Task 6); `resolveSchedule`, `pruneDates`, `localParts` (Task 1); `opera.setSchedule` (Task 3); `writeJsonAtomic` (Task 2); `cleanParams` (Task 10).
- Produces: azioni `savePlaylist(raw)` → `{ ok, playlist }` e `saveSchedule(raw)` → `{ ok, schedule, opera }`; scrittura atomica in `config/` (stesso nome dei file letti all'avvio), applicazione immediata; contenuto non valido → 400 con il messaggio di `resolvePlaylist`/`resolveSchedule`, file invariato. In `app.js` `schedule` e `playlistConfig` diventano `let`.

- [ ] **Step 1: Scrivi i test che falliscono** — aggiungi a `test/app-panel.test.js` (import `readFileSync` da `node:fs`, `join` da `node:path`):

```js
test('salva la playlist: file scritto, applicata subito, parametri validati; contenuto sbagliato 400 e file invariato', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE_PARAMS } }, async ({ call, login, renderer, configDir }) => {
    const r = await renderer();
    r.ws.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'b.js', params: { s: { min: 0, max: 1, default: 0.5 } } }] }));
    const cookie = await login();
    await until(async () => (await call('GET', '/api/panel/state', { cookie })).json.scenes[1].params.s);
    const saved = await call('PUT', '/api/panel/playlist', {
      cookie, body: { defaultMinutes: 5, items: [{ scene: 'b.js', minutes: 2, params: { s: 9, z: 1 } }, { scene: 'a.js', enabled: false }] },
    });
    assert.equal(saved.status, 200);
    const file = JSON.parse(readFileSync(join(configDir, 'playlist.json'), 'utf8'));
    assert.deepEqual(file.items[0], { scene: 'b.js', minutes: 2, params: { s: 1 }, enabled: true });
    assert.equal(file.items[1].enabled, false);
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'b.js' && m.params.s === 1));
    const bad = await call('PUT', '/api/panel/playlist', { cookie, body: { items: [{ scene: 'a' }] } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /voce 1: scene/);
    assert.deepEqual(JSON.parse(readFileSync(join(configDir, 'playlist.json'), 'utf8')), file);
    r.ws.close();
  });
});

test('salva gli orari: nuovo formato su file, applicati subito, date vecchie tolte; contenuto sbagliato 400', async () => {
  const now = Date.parse('2026-10-25T10:00:00Z');
  await withPanelApp({ now: () => now }, async ({ call, login, configDir }) => {
    const cookie = await login();
    const body = {
      timezone: 'UTC', latitude: 40.7259, longitude: 8.5557,
      programs: { Normale: [{ from: '00:00', brightness: 0.6 }], Evento: [{ from: '00:00', brightness: 1 }] },
      default: 'Normale', weekdays: { sun: 'Evento' }, dates: { '2026-10-01': 'Evento', '2026-12-31': 'Evento' },
      restartChromeAt: '04:00',
    };
    const saved = await call('PUT', '/api/panel/schedule', { cookie, body });
    assert.equal(saved.status, 200);
    assert.deepEqual(Object.keys(saved.json.schedule.dates), ['2026-12-31']);
    assert.equal(saved.json.opera.program, 'Evento'); // 25/10/2026 è domenica
    const file = JSON.parse(readFileSync(join(configDir, 'schedule.json'), 'utf8'));
    assert.deepEqual(file.weekdays, { sun: 'Evento' });
    assert.equal((await call('GET', '/api/status')).json.display.brightness, 1);
    const bad = await call('PUT', '/api/panel/schedule', { cookie, body: { ...body, default: 'Boh' } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /default: programma "Boh" inesistente/);
    assert.deepEqual(JSON.parse(readFileSync(join(configDir, 'schedule.json'), 'utf8')), file);
  });
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/app-panel.test.js`
Expected: FAIL (`PUT` → 404).

- [ ] **Step 3: Implementa in `server/app.js`**

1. Import: `import { writeJsonAtomic } from './files.js';`; aggiungi `pruneDates` e `localParts` all'import da `./scheduler/schedule.js`.
2. Sostituisci `const schedule = optional(scheduleFile, resolveSchedule);` con `let schedule = optional(scheduleFile, resolveSchedule);` e `const playlistConfig = optional(playlistFile, resolvePlaylist);` con `let playlistConfig = optional(playlistFile, resolvePlaylist);`.
3. Nell'oggetto `actions` aggiungi in fondo:

```js
    savePlaylist(raw) {
      const config = asBadRequest(() => resolvePlaylist(raw));
      config.items = config.items.map((it) => ({ ...it, params: cleanParams(it.scene, it.params) }));
      writeJsonAtomic(resolvePath(configDir, playlistFile), config);
      playlistConfig = { value: config, error: null };
      playlist.setConfig(config);
      log.info('Pannello: playlist salvata');
      return { ok: true, playlist: config };
    },
    async saveSchedule(raw) {
      const parsed = asBadRequest(() => resolveSchedule(raw));
      const next = pruneDates(parsed, localParts(now(), parsed.timezone).date);
      writeJsonAtomic(resolvePath(configDir, scheduleFile), next);
      schedule = { value: next, error: null };
      await opera.setSchedule(next);
      log.info('Pannello: orari salvati');
      return { ok: true, schedule: next, opera: opera.status() };
    },
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/app-panel.test.js`, poi `npm test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/app.js test/app-panel.test.js
git commit -m "API del pannello: playlist e orari salvati in modo atomico e applicati senza riavviare

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

### Task 12: WebSocket del pannello, documentazione e verifica d'insieme

**Files:**
- Modify: `server/hub.js` (riscritto), `server/app.js`, `docs/installazione.md`
- Test: `test/hub.test.js`, `test/app-panel.test.js`

**Interfaces:**
- Consumes: `sessions`, `sessionToken`, `sameOrigin` (Task 9); `panelState`, `trialOwner` (Task 9–10).
- Produces: `createHub({ …, isPanel = () => null, panelHello = () => ({}), onPanelClose = () => {} })` → aggiunge `toPanels(msg)`, `panels()` (numero), `panelKeys()` (chiavi di sessione aperte, senza doppioni). Un client è: renderer (`isRenderer`), pannello (`isPanel` restituisce la chiave di sessione: riceve `panelHello()` invece dello snapshot, non riceve le letture di `broadcast`), lettore (`canRead`), altrimenti chiuso con 1008. In `app.js`: pannello = `/ws?role=panel` con stessa origine e sessione valida; stato `{ type: 'state', state: panelState() }` alla connessione e ogni `panelPushMs` (opzione, 1000); la prova dal vivo finisce quando si chiude l'ultimo WebSocket della sessione che l'ha avviata.

- [ ] **Step 1: Scrivi i test che falliscono**

In `test/hub.test.js` aggiungi:

```js
test('pannello: messaggio di benvenuto, toPanels, niente letture, chiusura segnalata con la chiave', async () => {
  const closed = [];
  const h = await setup({
    getSnapshot: () => ({ readings: [] }),
    isPanel: (req) => (req.url.includes('role=panel') ? 'chiave-1' : null),
    panelHello: () => ({ type: 'state', state: { ciao: 1 } }),
    onPanelClose: (key) => closed.push(key),
  });
  try {
    const p = new WebSocket(`${h.url}?role=panel`);
    assert.deepEqual(await nextMessage(p), { type: 'state', state: { ciao: 1 } });
    const reader = new WebSocket(h.url);
    assert.equal((await nextMessage(reader)).type, 'snapshot');
    assert.equal(h.hub.panels(), 1);
    assert.deepEqual(h.hub.panelKeys(), ['chiave-1']);
    const got = [];
    p.on('message', (m) => got.push(JSON.parse(m).type));
    h.hub.broadcast({ type: 'reading' });
    h.hub.toPanels({ type: 'state' });
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(got, ['state']);
    p.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.deepEqual(closed, ['chiave-1']);
    assert.equal(h.hub.panels(), 0);
    reader.close();
  } finally {
    await h.stop();
  }
});
```

In `test/app-panel.test.js` aggiungi (import `WebSocket` da `ws`):

```js
test('WebSocket del pannello: stato subito e poi ogni secondo; senza sessione niente stato', async () => {
  await withPanelApp({ panelPushMs: 100 }, async ({ port, login }) => {
    const cookie = await login();
    const origin = `http://127.0.0.1:${port}`;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=panel`, { headers: { cookie, origin } });
    const got = [];
    ws.on('message', (m) => got.push(JSON.parse(m)));
    await until(() => got.length >= 2);
    assert.equal(got[0].type, 'state');
    assert.equal(got[0].state.opera.on, true);
    assert.equal(got[1].type, 'state');
    ws.close();
    const anon = new WebSocket(`ws://127.0.0.1:${port}/ws?role=panel`, { headers: { origin } });
    const first = await new Promise((resolve) => anon.once('message', (m) => resolve(JSON.parse(m))));
    assert.equal(first.type, 'snapshot'); // da questo computer è un lettore, non il pannello
    anon.close();
    const evil = new WebSocket(`ws://127.0.0.1:${port}/ws?role=panel`, { headers: { cookie, origin: 'http://evil.example' } });
    assert.equal((await new Promise((resolve) => evil.once('message', (m) => resolve(JSON.parse(m))))).type, 'snapshot');
    evil.close();
  });
});

test('prova dal vivo: chiusa la pagina del pannello che l\'ha avviata, la playlist riprende', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE } }, async ({ port, call, login, renderer }) => {
    const r = await renderer();
    const cookie = await login();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=panel`, { headers: { cookie, origin: `http://127.0.0.1:${port}` } });
    await new Promise((resolve) => ws.once('message', resolve));
    await call('POST', '/api/panel/trial', { cookie, body: { scene: 'b.js', params: {} } });
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'b.js'));
    ws.close();
    await until(async () => (await call('GET', '/api/panel/state', { cookie })).json.playlist.status.trial === null);
    await until(() => r.commands().at(-1).name === 'a.js');
    r.ws.close();
  });
});
```

- [ ] **Step 2: Esegui i test e verifica che falliscano**

Run: `node --test test/hub.test.js test/app-panel.test.js`
Expected: FAIL (`isPanel` ignorata, `panels` non definita; il pannello riceve lo snapshot).

- [ ] **Step 3: Implementa**

Sostituisci tutto `server/hub.js`:

```js
import { WebSocketServer } from 'ws';

export function createHub({
  server, path = '/ws', getSnapshot, onHeartbeat = () => {}, onCatalog = () => {},
  isRenderer = () => false, isPanel = () => null, canRead = () => true,
  panelHello = () => ({}), onPanelClose = () => {}, log = { warn() {} },
}) {
  const wss = new WebSocketServer({ server, path, maxPayload: 2 * 1024 * 1024 });
  // Il WebSocketServer ripete gli errori del server HTTP (es. porta occupata): senza listener il processo cadrebbe.
  wss.on('error', (err) => log.warn(`WebSocket: ${err.message}`));
  const renderers = new Set();
  const panels = new Map(); // WebSocket del pannello → chiave della sessione

  function ask(fn, req, what) {
    try {
      return fn(req);
    } catch (err) {
      log.warn(`${what} non riuscito: ${err.message}`);
      return null;
    }
  }

  // Chi è il client: il renderer di questo computer, il pannello con la sessione, un lettore ammesso; gli altri no.
  function classify(req) {
    if (ask(isRenderer, req, 'Riconoscimento del renderer') === true) return { role: 'renderer' };
    const key = ask(isPanel, req, 'Riconoscimento del pannello');
    if (typeof key === 'string') return { role: 'panel', key };
    if (ask(canRead, req, 'Controllo dell\'accesso') === true) return { role: 'reader' };
    return null;
  }

  wss.on('connection', (ws, req) => {
    // Senza listener un frame malformato farebbe cadere il processo.
    ws.on('error', (err) => log.warn(`Client WebSocket: ${err.message}`));
    const who = classify(req);
    if (!who) {
      ws.close(1008, 'accesso richiesto');
      return;
    }
    if (who.role === 'renderer') {
      renderers.add(ws);
      ws.on('close', () => renderers.delete(ws));
    } else if (who.role === 'panel') {
      panels.set(ws, who.key);
      ws.on('close', () => {
        panels.delete(ws);
        try {
          onPanelClose(who.key);
        } catch (err) {
          log.warn(`Chiusura del pannello non gestita: ${err.message}`);
        }
      });
    }
    try {
      const hello = who.role === 'panel' ? panelHello() : { type: 'snapshot', ...getSnapshot() };
      ws.send(JSON.stringify(hello));
    } catch (err) {
      log.warn(`Snapshot non inviato: ${err.message}`);
      ws.close(1011, 'errore interno');
      return;
    }
    ws.on('message', (buf) => {
      // Solo il renderer manda messaggi che contano: heartbeat e catalogo delle scene.
      if (who.role !== 'renderer') return;
      let msg;
      try { msg = JSON.parse(buf); } catch { return; }
      try {
        if (msg?.type === 'heartbeat') onHeartbeat(msg);
        else if (msg?.type === 'catalog') onCatalog(msg.scenes);
      } catch (err) {
        log.warn(`Messaggio del renderer non gestito: ${err.message}`);
      }
    });
  });

  function sendTo(clients, msg) {
    const text = JSON.stringify(msg);
    for (const client of clients) if (client.readyState === client.OPEN) client.send(text);
  }

  return {
    // Letture per renderer e lettori (il pannello riceve lo stato con toPanels).
    broadcast: (msg) => sendTo([...wss.clients].filter((c) => !panels.has(c)), msg),
    command: (msg) => sendTo(renderers, msg),
    toPanels: (msg) => sendTo(panels.keys(), msg),
    clients: () => wss.clients.size,
    renderers: () => renderers.size,
    panels: () => panels.size,
    panelKeys: () => [...new Set(panels.values())],
    close() {
      for (const client of wss.clients) client.terminate();
      return new Promise((resolve) => wss.close(resolve));
    },
  };
}
```

In `server/app.js`:

1. Import da `./panel/routes.js`: aggiungi `sameOrigin`.
2. Opzioni di `createApp`: aggiungi `panelPushMs = 1000,`.
3. In `createHub({ … })` aggiungi:

```js
    // Pannello: /ws?role=panel dalla sua pagina (stessa origine) con una sessione valida.
    isPanel: (req) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.searchParams.get('role') !== 'panel' || !sameOrigin(req)) return null;
      return sessions.check(sessionToken(req));
    },
    panelHello: () => ({ type: 'state', state: panelState() }),
    onPanelClose: (key) => {
      // Chiusa l'ultima pagina della sessione che ha avviato la prova: la playlist riprende.
      if (trialOwner === key && !hub.panelKeys().includes(key)) {
        trialOwner = null;
        playlist.endTrial();
        log.info('Pannello chiuso durante una prova: la playlist riprende');
      }
    },
```

4. Dopo `let starting = null;` aggiungi `let panelTimer = null;`. In `start()`, prima di `log.info(\`Server in ascolto sulla porta ${actual}\`);`, aggiungi:

```js
    // Stato in diretta per le pagine del pannello aperte.
    panelTimer = setInterval(() => {
      if (hub.panels() === 0) return;
      try {
        hub.toPanels({ type: 'state', state: panelState() });
      } catch (err) {
        log.warn(`Stato del pannello non inviato: ${err.message}`);
      }
    }, panelPushMs);
```

5. In `stop()`, dopo `await supervisor?.stop();`, aggiungi `clearInterval(panelTimer);`.

In `docs/installazione.md`:
- nella sezione 5, dopo la riga di `schedule.json` e `playlist.json`, aggiungi:

```markdown
- Password del pannello: `npm run password` (la chiede due volte, almeno 10 caratteri). Finisce in `config/admin.json`, fuori dal repository. Se la dimentichi, rilancia lo stesso comando.
- `panel.json` (facoltativo): `{ "secureCookies": true }` solo quando il pannello sarà raggiungibile in HTTPS da fuori.
```

- nella sezione 8, dopo la riga di `curl … /api/status`, aggiungi:

```markdown
- `curl -s http://127.0.0.1:8080/api/panel/auth`: `configured: true` (password impostata).
- `npm run cmd -- blackout on` spegne l'opera finché non si dà `npm run cmd -- blackout off`, anche dopo un riavvio: controlla di averla riaccesa prima di andare via.
```

- [ ] **Step 4: Esegui i test**

Run: `node --test test/hub.test.js test/app-panel.test.js`, poi `npm test`
Expected: PASS, nessun processo lasciato attivo.

- [ ] **Step 5: Commit**

```bash
git add server/hub.js server/app.js docs/installazione.md test/hub.test.js test/app-panel.test.js
git commit -m "WebSocket del pannello con lo stato in diretta; la prova finisce se si chiude la pagina; istruzioni per la password

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

- [ ] **Step 6: Verifica d'insieme (coordinatore, dopo il commit)**

Con `npm run vx400:fake` in un terminale e `npm run dev` in un altro (supervisore spento: il renderer si apre a mano su `http://127.0.0.1:8099/renderer/` in un browser). Il server legge la password da `config/admin.json` (fuori dal repository): se il file non c'è, crealo con `npm run password` usando una password di prova e cancellalo alla fine; se c'è già, chiedi la password all'utente invece di sovrascriverlo. Il file dei cookie va nella cartella scratchpad della sessione (qui sotto `$C`). Poi, con `O=http://127.0.0.1:8099`:

1. `curl -s $O/api/panel/auth` → `configured: true`.
2. `curl -s -c $C -H "Origin: $O" -H 'content-type: application/json' -d '{"password":"…"}' $O/api/panel/login` → `{"ok":true}`.
3. `curl -s -b $C $O/api/panel/state | head -c 600` → stato con `opera`, `today` (programma Normale, alba e tramonto di oggi), `scenes` con nome e parametri da `barre.js` e `orbita.js` (catalogo dal renderer aperto nel browser).
4. `curl -s -b $C -H "Origin: $O" -H 'content-type: application/json' -d '{}' $O/api/panel/opera/off` → nel browser il renderer va nero; il finto VX400 riceve `blackout`. `Ctrl+C` sul server e `npm run dev` di nuovo: l'opera resta spenta. `…/opera/on` → riaccesa.
5. `…/trial` con `{"scene":"orbita.js","params":{"speed":3}}` → nel browser Orbita gira veloce; `{"speed":0.5}` → rallenta senza ricaricare la scena; `…/trial/end` → torna la playlist.
6. `curl -s $O/api/status` da questo computer funziona; da un altro dispositivo in rete (`http://<ip-del-portatile>:8099/api/status`) → `401`.
7. Alla fine: `curl -s -b $C -H "Origin: $O" -H 'content-type: application/json' -d '{}' $O/api/panel/logout`; se hai creato `config/admin.json` di prova, cancellalo; `git status` pulito.

---

## Rimandato ad altri piani

**Piano 5b (interfaccia):** pagine in `panel/` servite su `/panel/` (e `/` reindirizza lì); Preact + htm copiati in `panel/vendor/`; accesso; schede Opera, Scene, Orari, Stato come da spec §6; avvisi sempre visibili; aggiornamento dal WebSocket `/ws?role=panel` e ricaricamento della miniatura da `/api/panel/thumbnail` quando cambia `thumbnailAt`; tutte le azioni con corpo JSON (anche `{}`).

**Piano 6 (kit e scene):** i parametri con `label` e `type` diventano lo standard nelle scene e nella guida; `osserva()`; kit online.

**Da verificare al collaudo:** significato dei numeri dei pattern del VX400; un pattern del VX400 dura al massimo 5 minuti (riapplicazione della modalità del driver).

## Note di esecuzione (2026-10-26)

Eseguito con subagent-driven-development sul ramo `piano-5a-motore-pannello`, commit d95bf8f..631b7cf, 376 test. Nessun VX400 vero, nessun `config/admin.json` lasciato sul disco (la verifica d'insieme ne ha creato uno di prova e l'ha cancellato).

**Verifica d'insieme** (`vx400:fake` + `npm run dev:soak`, Chrome con profilo dedicato): accesso e stato completo; catalogo delle scene dal renderer vero (Barre con `pulse`, Orbita con `speed`); "Opera spenta" porta il finto VX400 in blackout e resta dopo un riavvio del server (il primo comando di modalità al VX400 è il blackout); riaccesa torna agli orari (40% dopo il tramonto); prova dal vivo su Orbita con velocità 3 e poi 0,5, fine prova → playlist; con un'intestazione da proxy `/api/status` risponde 401 e `/api/command` 403.

**Decisioni prese durante l'esecuzione**
- Password: `npm run password` ripristina l'eco del terminale anche con Ctrl+C e si ferma se `stty` non funziona; password normalizzate NFC (accenti uguali da Terminale e browser); parametri scrypt fuori misura rifiutati.
- Accesso: i controlli della password passano uno alla volta (richieste in parallelo non aggirano il blocco dopo 5 errori), il corpo si legge prima della coda (un client lento non blocca gli altri); il cookie si rinnova nel browser a ogni uso.
- Fiducia locale: una richiesta che porta intestazioni da proxy (`Forwarded`, `X-Forwarded-For`, `X-Forwarded-Host`, `X-Real-IP`, `CF-Connecting-IP`) non è mai "da questo computer" (letture interne, `/api/command`, renderer).
- Pattern di test del VX400 rifiutati con l'opera spenta (accenderebbero i LED); pattern dell'app solo come stringa.
- WebSocket: un lettore con la sessione deve avere la stessa origine; `role=panel` senza sessione valida viene chiuso (1008); le pagine del pannello si chiudono a logout, cambio password (le altre sessioni) e sessione scaduta.
- **Playlist e orari salvati dal pannello vanno in `data/`**; `config/playlist.json` e `config/schedule.json` restano i valori di partenza versionati (un `git pull` non va in conflitto e gli aggiornamenti non cancellano le modifiche). All'avvio vale la copia in `data/` se è valida.
- Salvataggi senza `items` o senza `programs` rifiutati (400); salvare la playlist non interrompe una scena scelta con "Scegli"; salvare gli orari ricalcola la scadenza della luminosità a mano.
- La prova dal vivo finisce quando si chiude l'ultima pagina del pannello della sessione che l'ha avviata, solo se è ancora in corso.

**Requisiti per il piano 5b (interfaccia)**
- Tutte le azioni con corpo JSON (anche `{}`) e `Origin` della pagina; WebSocket `/ws?role=panel`; miniatura da `/api/panel/thumbnail` quando cambia `thumbnailAt`.
- Se in futuro si aggiungono letture GET interne, vanno messe nell'elenco `INTERNAL` di `server/app.js`.
- Decidere se `/renderer/`, `/scenes/`, `/shared/` restano pubblici quando il pannello sarà esposto.
- Mostrare: scadenza della luminosità a mano (può non esserci), `restartChromeAt`/`timezone` salvati valgono dal prossimo avvio del server.

**Prima di esporre il pannello da fuori** (non in questo piano)
- Il tunnel deve aggiungere `X-Forwarded-For` o `CF-Connecting-IP` (Cloudflare Tunnel sì; `ssh -R` no); prova obbligatoria: attraverso il tunnel `/api/status` → 401. Valutare un'opzione strutturale (es. `trustLocal: false` o una porta dedicata al tunnel).
- Il blocco globale dopo 5 errori permette a chiunque di impedire nuovi accessi (le sessioni aperte restano valide): registrare l'indirizzo d'origine dei tentativi.
- Un lettore WebSocket da questo computer è ancora accettato con qualsiasi origine (il Mac mini non naviga).

**Minori rimasti** (nessuno blocca): ora ambigua del cambio d'ora (02:00–02:59) gestita in modo diverso da `stateAt` e `upcoming`; programma chiamato `__proto__` dà un errore poco chiaro; `nextDifferent` guarda 3 giorni avanti; default dei parametri non allineati a `step`; `buildCatalog` senza `.catch` e scene importate due volte all'avvio; `show`/`trial` mandano comandi anche a playlist ferma; renderer con un codice vecchio non scollegato al riavvio di Chrome (lo chiude la chiusura del processo); `opera.check` non serializza tick e comandi (si riallinea da solo); nessun `fsync` prima della rinomina; alcuni casi limite senza test (vedi le revisioni).
