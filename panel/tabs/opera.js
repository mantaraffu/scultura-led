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
        <label for="luminosita">${opera.on ? `Luminosità ${shown}%` : 'Luminosità'}</label>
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
