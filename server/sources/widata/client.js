// API REST di WiData (non documentata, ricostruita dal portale Smart City Xplore).
export function createWidataClient({
  baseUrl, email, password, fetch = globalThis.fetch, now = () => Date.now(), timeoutMs = 15000,
}) {
  let token = null;
  let refreshToken = null;
  let expiresAt = 0;

  async function post(path, body) {
    return fetch(`${baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  const invalid = () => new Error('WiData: risposta di login non valida');

  async function keep(res) {
    let data;
    try { data = await res.json(); } catch { throw invalid(); }
    if (typeof data?.access_token !== 'string' || data.access_token === '') throw invalid();
    const expiresIn = Number.isFinite(data.expires_in) ? data.expires_in : 3600;
    token = data.access_token;
    if (typeof data.refresh_token === 'string' && data.refresh_token !== '') refreshToken = data.refresh_token;
    expiresAt = now() + (expiresIn - 60) * 1000;
  }

  async function login() {
    // Stile OAuth2 "password grant": il campo è username anche se contiene l'email.
    const res = await post('/oauth/login', { grant_type: 'password', username: email, password });
    if (!res.ok) throw new Error(`WiData: login rifiutato (${res.status})`);
    await keep(res);
  }

  async function renew() {
    if (!token) return login();
    const res = await post('/oauth/token/refresh', { grant_type: 'refresh_token', refresh_token: refreshToken }).catch(() => null);
    if (res?.ok) {
      try { return await keep(res); } catch { /* risposta inutilizzabile: nuovo login */ }
    }
    return login();
  }

  // Login e rinnovo sono condivisi: get() concorrenti aspettano la stessa promessa.
  let pending = null;
  async function ensureToken() {
    if (token && now() < expiresAt) return;
    pending ??= renew().finally(() => { pending = null; });
    return pending;
  }

  async function send(path) {
    return fetch(`${baseUrl}${path}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/json' },
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  return {
    async get(path) {
      await ensureToken();
      const used = token;
      let res = await send(path);
      if (res.status === 401) {
        if (token === used) token = null; // un altro get() potrebbe aver già rifatto il login
        await ensureToken();
        res = await send(path);
      }
      if (!res.ok) throw new Error(`WiData: errore ${res.status} su ${path}`);
      return res.json();
    },
  };
}
