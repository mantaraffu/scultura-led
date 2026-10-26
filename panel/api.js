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
