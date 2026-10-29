import { html, useState } from '#preact';
import { ago, clock } from '../format.js';
import { Card, Rows } from '../ui.js';

const yes = (v) => (v ? 'sì' : 'no');

// Scheda Stato: diagnostica tecnica, eventi, pattern di prova, account (spec del pannello §6.2).
export function StatoTab({ state, api, notify, onLogout }) {
  const timezone = state.schedule.config.timezone;
  const now = state.generatedAt;
  const [filter, setFilter] = useState('tutti');
  const [vxRaw, setVxRaw] = useState('1');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);

  async function run(action, ok) {
    try {
      await action();
      if (ok) notify({ text: ok });
    } catch (err) {
      notify({ text: err.message, error: true });
    }
  }

  // Esegue un'azione che non deve partire due volte insieme (password, esci).
  async function runOnce(action, ok) {
    if (busy) return;
    setBusy(true);
    try {
      await run(action, ok);
    } finally {
      setBusy(false);
    }
  }

  const vxNumber = Number(vxRaw);
  const vxValid = vxRaw.trim() !== '' && Number.isInteger(vxNumber) && vxNumber >= 0 && vxNumber <= 255;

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
    <${Card} title=${v.controller ?? 'VX400'}>
      ${v.enabled
        ? html`<${Rows} rows=${[
            ['Collegato', yes(v.connected)],
            ['Collegamento', v.path ?? `${v.host}:${v.port}`],
            ['Modello', v.model ?? '—'],
            ['Ultima risposta', ago(v.lastAck, now)],
            ['Ultimo errore', v.lastError ?? 'nessuno'],
            ['Tentativi falliti', String(v.failures ?? 0)],
            ...(v.controller === 'MCTRL660' ? [] : [['Ingresso HDMI', v.inputStatus ?? 'non letto']]),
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
        <strong>${src.name}</strong> ${src.ok === false ? 'errore' : src.ok === null ? 'in attesa' : 'ok'} · ultimo dato ${ago(src.lastSuccess, now)}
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
            <input type="number" min="0" max="255" step="1" value=${vxRaw} aria-label="Numero del pattern del VX400"
              onInput=${(e) => setVxRaw(e.target.value)} />
            <button disabled=${!vxValid} onClick=${() => run(() => api.testPattern('vx400', Number(vxRaw)), `Pattern ${Number(vxRaw)} sul VX400`)}>Prova sul VX400</button>
            <button class="ghost" onClick=${() => run(() => api.testPattern('vx400', null), 'VX400 normale')}>VX400 normale</button>
          </div>`
        : null}
    </${Card}>
    <${Card} title="Account">
      <form class="password" onSubmit=${(e) => {
        e.preventDefault();
        runOnce(async () => {
          await api.changePassword(current, next);
          setCurrent('');
          setNext('');
        }, 'Password cambiata: le altre sessioni sono state chiuse');
      }}>
        <input type="password" autocomplete="current-password" aria-label="Password attuale" placeholder="Password attuale"
          value=${current} onInput=${(e) => setCurrent(e.target.value)} />
        <input type="password" autocomplete="new-password" aria-label="Nuova password" placeholder="Nuova password (almeno 10 caratteri)"
          value=${next} onInput=${(e) => setNext(e.target.value)} />
        <button type="submit" disabled=${busy || current === '' || next === ''}>Cambia password</button>
      </form>
      <button class="ghost" disabled=${busy} onClick=${() => runOnce(async () => { await api.logout(); onLogout(); })}>Esci</button>
    </${Card}>
  </div>`;
}
