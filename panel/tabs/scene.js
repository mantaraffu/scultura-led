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
  const trialBox = useRef(null);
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
  // Aprendo la prova, il riquadro dei parametri va in vista (sul telefono sta sotto la playlist).
  useEffect(() => {
    if (editing !== null) trialBox.current?.scrollIntoView?.({ block: 'start', behavior: 'smooth' });
  }, [editing]);

  // Le modifiche partono sempre dalla bozza più recente: due modifiche ravvicinate non si perdono.
  const changeItems = (fn) => draft.set((prev) => {
    const base = prev ?? playlist.config;
    return { ...base, items: fn(base.items) };
  });
  const update = (i, patch) => changeItems((list) => list.map((it, k) => (k === i ? { ...it, ...patch } : it)));
  const move = (i, d) => changeItems((list) => {
    const j = i + d;
    if (j < 0 || j >= list.length) return list;
    const next = list.slice();
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  });

  async function save(next = config) {
    clearTimeout(timer.current);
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
    sawTrial.current = false;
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
    draft.set(next);
    await api.trialEnd().catch(() => {});
    await save(next);
  }

  async function cancelTrial() {
    clearTimeout(timer.current);
    sawTrial.current = false;
    setEditing(null);
    try {
      await api.trialEnd();
      notify({ text: 'Prova annullata' });
    } catch (err) {
      fail(err);
    }
  }

  const locked = editing !== null;
  const trialScene = editing !== null ? byFile.get(items[editing]?.scene) : null;
  const defs = trialScene?.params ?? {};

  return html`<div class="tab tab-scene">
    <${Card} title="Playlist">
      ${locked ? html`<p class="muted">Chiudi la prova per modificare la playlist.</p>` : null}
      ${items.length === 0
        ? html`<p class="muted">Playlist vuota: girano tutte le scene in ordine alfabetico, ${config.defaultMinutes} minuti ciascuna.</p>`
        : html`<ol class="playlist">${items.map((it, i) => html`<li class=${it.enabled ? '' : 'off'}>
            <button class="name link" onClick=${() => startTrial(i)}>${nameOf(it.scene)}</button>
            <label class="minutes">min
              <input type="number" min="1" step="1" value=${it.minutes} aria-label=${`Minuti per ${nameOf(it.scene)}`} disabled=${locked}
                onChange=${(e) => update(i, { minutes: Number(e.target.value) })} />
            </label>
            <${Toggle} checked=${it.enabled} label="attiva" disabled=${locked} onChange=${(v) => update(i, { enabled: v })} />
            <span class="order">
              <button class="ghost" aria-label="Sposta su" disabled=${locked || i === 0} onClick=${() => move(i, -1)}>↑</button>
              <button class="ghost" aria-label="Sposta giù" disabled=${locked || i === items.length - 1} onClick=${() => move(i, 1)}>↓</button>
              <button class="ghost" aria-label=${`Togli ${nameOf(it.scene)}`} disabled=${locked} onClick=${() => changeItems((list) => list.filter((_, k) => k !== i))}>✕</button>
            </span>
          </li>`)}</ol>`}
      <select aria-label="Aggiungi una scena" disabled=${locked} onChange=${(e) => {
        const file = e.target.value;
        e.target.value = '';
        if (file) changeItems((list) => [...list, { scene: file, minutes: config.defaultMinutes, params: {}, enabled: true }]);
      }}>
        <option value="">+ Aggiungi una scena…</option>
        ${scenes.map((s) => html`<option value=${s.file}>${s.name}</option>`)}
      </select>
      ${items.length > 0 ? html`<p class="muted">Tocca il nome di una scena per provarne i parametri sull'opera.</p>` : null}
    </${Card}>
    ${editing !== null && items[editing]
      ? html`<div ref=${trialBox}><${Card} title=${`Prova: ${nameOf(items[editing].scene)}`}>
          <p class="muted">L'opera mostra questa scena mentre regoli. "Salva nella playlist" tiene i valori; senza modifiche per 5 minuti la prova finisce da sola.</p>
          ${Object.keys(defs).length === 0
            ? html`<p>Questa scena non ha parametri regolabili.</p>`
            : Object.entries(defs).map(([key, def]) => html`<${ParamControl} name=${key} def=${def}
                value=${params[key] ?? def.default} onChange=${(v) => changeParam(key, v)} />`)}
          <div class="row">
            <button class="ghost" onClick=${cancelTrial}>Annulla la prova</button>
            <button class="primary" onClick=${keepTrial}>Salva nella playlist</button>
          </div>
        </${Card}></div>`
      : null}
    ${locked ? null : html`<${SaveBar} dirty=${draft.dirty} busy=${busy} onSave=${() => save()} onCancel=${draft.reset} />`}
  </div>`;
}
