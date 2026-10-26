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

export function Toggle({ checked, label, onChange, disabled = false }) {
  return html`<label class="toggle">
    <input type="checkbox" role="switch" checked=${checked} disabled=${disabled} onChange=${(e) => onChange(e.target.checked)} />
    <span>${label}</span>
  </label>`;
}

// Passo "tondo" quando la scena non lo dichiara: circa un centesimo dell'intervallo (0.1–3 → 0.01).
const roundStep = (min, max) => (max > min ? 10 ** Math.floor(Math.log10((max - min) / 100)) : 'any');

const fmt = (v) => (Number.isInteger(v) ? String(v) : String(Number(v.toFixed(2))));

// Controllo guidato di un parametro dichiarato dalla scena (spec del pannello §3.1).
export function ParamControl({ name, def, value, onChange }) {
  const id = `param-${name}`;
  const label = html`<label for=${id}>${def.label}</label>`;
  if (def.type === 'number' && def.min !== null && def.max !== null) {
    const step = def.step ?? roundStep(def.min, def.max);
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
