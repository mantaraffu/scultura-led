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
  onSessionsChanged = () => {}, now = () => Date.now(), log = { info() {}, warn() {} },
}) {
  // Sessioni chiuse: le pagine del pannello aperte con quelle sessioni vanno chiuse subito.
  function sessionsChanged() {
    try {
      onSessionsChanged();
    } catch (err) {
      log.warn(`Pannello: chiusura delle pagine aperte non riuscita: ${err.message}`);
    }
  }

  const cookie = (value, maxAge) => `${COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${maxAge}${secureCookies ? '; Secure' : ''}`;

  // Un solo controllo della password alla volta: gli accessi in parallelo non devono vedere il blocco prima che l'errore precedente sia registrato.
  let loginQueue = Promise.resolve();

  async function login(req, res) {
    // Il corpo si legge prima di entrare in coda: un client lento non deve bloccare gli altri accessi.
    const { password } = await readJson(req, 4 * 1024);
    const run = loginQueue.then(() => checkLogin(password, res));
    loginQueue = run.catch(() => {});
    return run;
  }

  async function checkLogin(password, res) {
    const locked = limiter.lockedUntil();
    if (locked) throw new HttpError(429, `troppi tentativi sbagliati: riprova tra ${Math.ceil((locked - now()) / 60000)} minuti`);
    const admin = readAdmin(adminFile);
    if (!admin) throw new HttpError(409, 'password non impostata: sul Mac esegui npm run password');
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
    sessionsChanged();
    log.info('Pannello: password cambiata, chiuse le altre sessioni');
    sendJson(res, 200, { ok: true });
  }

  async function route(req, res, pathname) {
    const name = `${req.method} ${pathname}`;
    // Un'altra pagina web aperta nel browser non deve poter comandare l'opera.
    if (req.method !== 'GET' && !sameOrigin(req)) throw new HttpError(403, 'richiesta da un\'altra pagina: non permessa');
    if (name === 'GET /api/panel/auth') {
      const locked = limiter.lockedUntil();
      const loggedIn = sessions.check(sessionToken(req)) !== null;
      return sendJson(res, 200, {
        configured: readAdmin(adminFile) !== null,
        loggedIn,
        lockedUntil: locked ? new Date(locked).toISOString() : null,
      }, loggedIn ? { 'set-cookie': cookie(sessionToken(req), MAX_AGE_S) } : {});
    }
    if (name === 'POST /api/panel/login') return login(req, res);
    const token = sessionToken(req);
    const key = sessions.check(token);
    if (key === null) throw new HttpError(401, 'accesso richiesto');
    if (name === 'POST /api/panel/logout') {
      sessions.destroy(token);
      sessionsChanged();
      return sendJson(res, 200, { ok: true }, { 'set-cookie': cookie('', 0) });
    }
    if (name === 'POST /api/panel/password') return changePassword(req, res, key);
    if (name === 'GET /api/panel/state') return sendJson(res, 200, getState(), { 'set-cookie': cookie(token, MAX_AGE_S) });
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
