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
  // Il valore corrente sta anche in un ref: un invio subito dopo la digitazione non deve leggere una password vecchia.
  const typed = useRef('');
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
      await api.login(typed.current);
      typed.current = '';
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
    <input id="password" type="password" autocomplete="current-password" value=${password} onInput=${(e) => { typed.current = e.target.value; setPassword(e.target.value); }} />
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
    setLink('online');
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
    let cancelled = false;
    setLink('online');
    api.state().then((s) => { if (!cancelled) setState(s); }, () => {});
    const live = connect({
      url: liveUrl(location),
      onState: setState,
      onStatus: (status) => (status === 'denied' ? loggedOut() : setLink(status)),
    });
    return () => { cancelled = true; live.close(); };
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
