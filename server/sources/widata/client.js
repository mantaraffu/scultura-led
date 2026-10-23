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

  function keep(data) {
    token = data.access_token;
    refreshToken = data.refresh_token;
    expiresAt = now() + (data.expires_in - 60) * 1000;
  }

  async function login() {
    const res = await post('/oauth/login', { email, password });
    if (!res.ok) throw new Error(`WiData: login rifiutato (${res.status})`);
    keep(await res.json());
  }

  async function ensureToken() {
    if (!token) return login();
    if (now() < expiresAt) return;
    const res = await post('/oauth/token/refresh', { refresh_token: refreshToken }).catch(() => null);
    if (res?.ok) keep(await res.json());
    else await login();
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
      let res = await send(path);
      if (res.status === 401) {
        token = null;
        await ensureToken();
        res = await send(path);
      }
      if (!res.ok) throw new Error(`WiData: errore ${res.status} su ${path}`);
      return res.json();
    },
  };
}
