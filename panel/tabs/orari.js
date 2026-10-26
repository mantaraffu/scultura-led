import { html, useState, useRef } from '#preact';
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
  const [program, setProgramState] = useState(programOf(schedule, date));
  const [mode, setModeState] = useState('day');
  // Copia sempre aggiornata: un tocco subito dopo l'altro non deve leggere valori vecchi.
  const chosen = useRef({ program, mode });
  const setProgram = (p) => { chosen.current.program = p; setProgramState(p); };
  const setMode = (m) => { chosen.current.mode = m; setModeState(m); };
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
      <button class="primary" onClick=${() => onApply(chosen.current.program, chosen.current.mode)}>Applica</button>
    </div>
  </div>`;
}

function Programs({ schedule, colors, apply, onEdit }) {
  const [name, setNameState] = useState('');
  const typed = useRef('');
  const setName = (v) => { typed.current = v; setNameState(v); };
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
      const wanted = typed.current;
      if (apply((s) => addProgram(s, wanted, s.default))) {
        onEdit(wanted.trim());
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
          ? html`<input aria-label="Ora" type="time" value=${f.time} onChange=${(e) => { if (e.target.value) update(i, (old) => withLevel(old, e.target.value)); }} />`
          : html`<input aria-label="Minuti di scarto" type="number" step="5" value=${f.offset}
              onChange=${(e) => update(i, (old) => withLevel(old, formatFrom({ ...f, offset: Math.round(Number(e.target.value)) || 0 })))} /><span class="muted">min</span>`}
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
  // Il programma in modifica può sparire (salvataggio, altro dispositivo): si torna all'elenco.
  if (editing && !s.programs[editing]) setEditing(null);
  const pointsOf = (changes) => changes.map((c) => ({ minutes: changeMinutes(c.from, sun), level: c.blackout ? null : c.brightness }));

  // Applica una modifica alla bozza; un errore (es. nome già usato) diventa un messaggio.
  // `latest` tiene sempre la bozza corrente, anche tra due modifiche prima del ridisegno.
  const latest = useRef(s);
  latest.current = s;
  function apply(fn) {
    try {
      const next = fn(latest.current);
      latest.current = next;
      draft.set(next);
      return true;
    } catch (err) {
      notify({ text: err.message, error: true });
      return false;
    }
  }

  async function save() {
    setBusy(true);
    const sent = latest.current;
    try {
      await api.saveSchedule(sent);
      // Se nel frattempo la bozza è cambiata, le modifiche nuove restano.
      if (JSON.stringify(latest.current) === JSON.stringify(sent)) draft.reset();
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
      : editing && s.programs[editing]
        ? html`<${ProgramEditor} schedule=${s} name=${editing} apply=${apply} pointsOf=${pointsOf} onRename=${setEditing} onBack=${() => setEditing(null)} />`
        : html`<${Programs} schedule=${s} colors=${colors} apply=${apply} onEdit=${setEditing} />`}
    ${picked
      ? html`<${DaySheet} key=${picked} schedule=${s} date=${picked} colors=${colors} onClose=${() => setPicked(null)}
          onApply=${(program, mode) => { apply((x) => assignDay(x, picked, program, mode)); setPicked(null); }} />`
      : null}
    <${SaveBar} dirty=${draft.dirty} busy=${busy} onSave=${save} onCancel=${() => { draft.reset(); setEditing(null); }} />
  </div>`;
}
