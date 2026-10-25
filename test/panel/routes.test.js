import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPanelRoutes, resolvePanelConfig, sameOrigin, sessionToken } from '../../server/panel/routes.js';
import { createSessions, createLimiter, writeAdmin, readAdmin, verifyPassword } from '../../server/panel/auth.js';
import { HttpError } from '../../server/http.js';
import { call, PASSWORD } from '../helpers/panel-app.js';

async function setup({ admin = true, secureCookies = false, actions = {}, onSessionsChanged } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'routes-'));
  const adminFile = join(dir, 'admin.json');
  if (admin) await writeAdmin(adminFile, PASSWORD);
  const t = { v: Date.parse('2026-10-25T10:00:00Z') };
  const now = () => t.v;
  const logs = [];
  const sessions = createSessions({ file: join(dir, 'sessions.json'), now });
  const limiter = createLimiter({ now });
  const routes = createPanelRoutes({
    adminFile, sessions, limiter, secureCookies, actions, now, onSessionsChanged,
    getState: () => ({ stato: 'ok' }),
    getThumbnail: () => Buffer.from([0xff, 0xd8]),
    log: { info: (m) => logs.push(m), warn: (m) => logs.push(m) },
  });
  const server = createServer((req, res) => {
    routes.handle(req, res, new URL(req.url, 'http://x').pathname).then((done) => {
      if (!done) {
        res.writeHead(418);
        res.end();
      }
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const api = (method, path, opts) => call(port, method, path, opts);
  const login = async (password = PASSWORD) => {
    const res = await api('POST', '/api/panel/login', { body: { password } });
    return { res, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] ?? null };
  };
  return {
    port, api, login, t, logs, adminFile, sessions,
    done: async () => { await new Promise((r) => server.close(r)); rmSync(dir, { recursive: true, force: true }); },
  };
}

test('fuori dal pannello: handle restituisce false', async () => {
  const s = await setup();
  try {
    assert.equal((await s.api('GET', '/api/status')).status, 418);
  } finally {
    await s.done();
  }
});

test('senza password impostata: configured false, login 409 con le istruzioni', async () => {
  const s = await setup({ admin: false });
  try {
    assert.deepEqual((await s.api('GET', '/api/panel/auth')).json, { configured: false, loggedIn: false, lockedUntil: null });
    const { res } = await s.login();
    assert.equal(res.status, 409);
    assert.match(res.json.error, /npm run password/);
  } finally {
    await s.done();
  }
});

test('accesso: cookie HttpOnly, SameSite=Strict, 30 giorni; password sbagliata 401', async () => {
  const s = await setup();
  try {
    const bad = await s.login('sbagliata-sbagliata');
    assert.equal(bad.res.status, 401);
    assert.match(bad.res.json.error, /password sbagliata/);
    const { res, cookie } = await s.login();
    assert.equal(res.status, 200);
    const header = res.headers['set-cookie'][0];
    assert.match(header, /^scultura_session=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=\/; Max-Age=2592000$/);
    assert.deepEqual((await s.api('GET', '/api/panel/auth', { cookie })).json, { configured: true, loggedIn: true, lockedUntil: null });
  } finally {
    await s.done();
  }
});

test('senza sessione: 401 su stato, miniatura e azioni; con la sessione: 200', async () => {
  const s = await setup({ actions: { operaOff: async () => ({ ok: true, fatto: 1 }) } });
  try {
    for (const [method, path] of [['GET', '/api/panel/state'], ['GET', '/api/panel/thumbnail']]) {
      assert.equal((await s.api(method, path)).status, 401, path);
    }
    assert.equal((await s.api('POST', '/api/panel/opera/off', { body: {} })).status, 401);
    const { cookie } = await s.login();
    assert.deepEqual((await s.api('GET', '/api/panel/state', { cookie })).json, { stato: 'ok' });
    const thumb = await s.api('GET', '/api/panel/thumbnail', { cookie });
    assert.equal(thumb.headers['content-type'], 'image/jpeg');
    assert.deepEqual((await s.api('POST', '/api/panel/opera/off', { cookie, body: {} })).json, { ok: true, fatto: 1 });
  } finally {
    await s.done();
  }
});

test('5 accessi sbagliati: blocco di 5 minuti per tutti (429), poi si riprova', async () => {
  const s = await setup();
  try {
    for (let i = 0; i < 5; i++) assert.equal((await s.login('sbagliata-sbagliata')).res.status, 401);
    const locked = await s.login();
    assert.equal(locked.res.status, 429);
    assert.match(locked.res.json.error, /riprova tra 5 minuti/);
    assert.match(s.logs.join(), /bloccato/);
    assert.equal((await s.api('GET', '/api/panel/auth')).json.lockedUntil, '2026-10-25T10:05:00.000Z');
    s.t.v += 5 * 60 * 1000;
    assert.equal((await s.login()).res.status, 200);
  } finally {
    await s.done();
  }
});

test('richieste che modificano da un\'altra origine o senza Origin: 403', async () => {
  const s = await setup({ actions: { operaOff: async () => ({ ok: true }) } });
  try {
    const { cookie } = await s.login();
    assert.equal((await s.api('POST', '/api/panel/login', { body: { password: PASSWORD }, origin: 'http://evil.example' })).status, 403);
    assert.equal((await s.api('POST', '/api/panel/opera/off', { cookie, body: {}, origin: 'http://evil.example' })).status, 403);
    assert.equal((await s.api('POST', '/api/panel/opera/off', { cookie, body: {}, origin: null })).status, 403);
    assert.equal((await s.api('GET', '/api/panel/state', { cookie, origin: null })).status, 200);
  } finally {
    await s.done();
  }
});

test('azioni: argomenti dal corpo e dalla sessione; azione mancante 404; corpo non JSON 415; errori con il loro codice', async () => {
  const calls = [];
  const s = await setup({
    actions: {
      brightness: async (v) => { calls.push(['brightness', v]); },
      trial: async (scene, params, key) => { calls.push(['trial', scene, params, typeof key]); return { ok: true }; },
      sceneShow: async () => { throw new HttpError(400, 'scena non trovata: x.js'); },
      sceneNext: async () => { throw new Error('rotto'); },
    },
  });
  try {
    const { cookie } = await s.login();
    assert.deepEqual((await s.api('POST', '/api/panel/brightness', { cookie, body: { value: 0.5 } })).json, { ok: true });
    await s.api('POST', '/api/panel/trial', { cookie, body: { scene: 'a.js', params: { k: 1 } } });
    assert.deepEqual(calls, [['brightness', 0.5], ['trial', 'a.js', { k: 1 }, 'string']]);
    assert.equal((await s.api('POST', '/api/panel/opera/off', { cookie, body: {} })).status, 404);
    assert.equal((await s.api('POST', '/api/panel/brightness', { cookie, body: 'value=1', type: 'application/x-www-form-urlencoded' })).status, 415);
    const show = await s.api('POST', '/api/panel/scene/show', { cookie, body: { scene: 'x.js' } });
    assert.deepEqual([show.status, show.json.error], [400, 'scena non trovata: x.js']);
    const next = await s.api('POST', '/api/panel/scene/next', { cookie, body: {} });
    assert.deepEqual([next.status, next.json.error], [500, 'errore interno']);
    assert.match(s.logs.join(), /rotto/);
  } finally {
    await s.done();
  }
});

test('logout chiude la sessione; il cambio password chiude le altre sessioni', async () => {
  const s = await setup();
  try {
    const a = (await s.login()).cookie;
    const b = (await s.login()).cookie;
    const wrong = await s.api('POST', '/api/panel/password', { cookie: a, body: { current: 'sbagliata-sbagliata', next: 'nuova-password-1' } });
    assert.equal(wrong.status, 400);
    const short = await s.api('POST', '/api/panel/password', { cookie: a, body: { current: PASSWORD, next: 'corta' } });
    assert.match(short.json.error, /almeno 10/);
    assert.equal((await s.api('POST', '/api/panel/password', { cookie: a, body: { current: PASSWORD, next: 'nuova-password-1' } })).status, 200);
    assert.equal(await verifyPassword('nuova-password-1', readAdmin(s.adminFile).hash), true);
    assert.equal((await s.api('GET', '/api/panel/state', { cookie: b })).status, 401);
    assert.equal((await s.api('GET', '/api/panel/state', { cookie: a })).status, 200);
    const out = await s.api('POST', '/api/panel/logout', { cookie: a, body: {} });
    assert.match(out.headers['set-cookie'][0], /^scultura_session=; .*Max-Age=0/);
    assert.equal((await s.api('GET', '/api/panel/state', { cookie: a })).status, 401);
  } finally {
    await s.done();
  }
});

test('secureCookies: cookie con Secure; resolvePanelConfig; sameOrigin; sessionToken', async () => {
  const s = await setup({ secureCookies: true });
  try {
    assert.match((await s.login()).res.headers['set-cookie'][0], /; Secure$/);
  } finally {
    await s.done();
  }
  assert.deepEqual(resolvePanelConfig({}), { secureCookies: false });
  assert.throws(() => resolvePanelConfig({ secureCookies: 'sì' }), /secureCookies/);
  const req = (origin, host = 'scultura.local:8080') => ({ headers: { origin, host } });
  assert.equal(sameOrigin(req('http://scultura.local:8080')), true);
  assert.equal(sameOrigin(req('https://scultura.local:8080')), true);
  assert.equal(sameOrigin(req('http://altro:8080')), false);
  assert.equal(sameOrigin(req(undefined)), false);
  assert.equal(sessionToken({ headers: { cookie: 'a=1; scultura_session=xyz=; b=2' } }), 'xyz=');
  assert.equal(sessionToken({ headers: {} }), null);
});

test('accessi in parallelo: il blocco dopo 5 errori non si aggira (5 volte 401, il resto 429)', async () => {
  const s = await setup();
  try {
    const results = await Promise.all(Array.from({ length: 8 }, () => s.login('sbagliata-sbagliata')));
    const codes = results.map((r) => r.res.status);
    assert.equal(codes.filter((c) => c === 401).length, 5);
    assert.equal(codes.filter((c) => c === 429).length, 3);
  } finally {
    await s.done();
  }
});

test('un accesso con il corpo incompleto non rallenta gli altri accessi', async () => {
  const s = await setup();
  const stalled = request({ host: '127.0.0.1', port: s.port, method: 'POST', path: '/api/panel/login', headers: { origin: `http://127.0.0.1:${s.port}`, 'content-type': 'application/json', 'content-length': '100' } });
  stalled.on('error', () => {});
  try {
    stalled.write('{"password":');
    await new Promise((r) => setTimeout(r, 100));
    const t0 = Date.now();
    const { res } = await s.login();
    assert.equal(res.status, 200);
    assert.ok(Date.now() - t0 < 1000);
  } finally {
    stalled.destroy();
    await s.done();
  }
});

test('il cookie si rinnova con state e auth; senza sessione niente Set-Cookie', async () => {
  const s = await setup({ secureCookies: true });
  try {
    assert.equal((await s.api('GET', '/api/panel/auth')).headers['set-cookie'], undefined);
    const { cookie } = await s.login();
    for (const path of ['/api/panel/state', '/api/panel/auth']) {
      const res = await s.api('GET', path, { cookie });
      assert.equal(res.headers['set-cookie'][0], `${cookie}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000; Secure`, path);
    }
  } finally {
    await s.done();
  }
});

test('logout e cambio password avvisano onSessionsChanged dopo aver chiuso le sessioni', async () => {
  const seen = [];
  const keys = {};
  const s = await setup({ onSessionsChanged: () => seen.push(s.sessions.valid(keys.b)) });
  try {
    const a = (await s.login()).cookie;
    const b = (await s.login()).cookie;
    keys.b = s.sessions.check(b.split('=')[1]);
    await s.api('POST', '/api/panel/password', { cookie: a, body: { current: PASSWORD, next: 'nuova-password-1' } });
    assert.deepEqual(seen, [false]); // b già chiusa quando arriva l'avviso
    await s.api('POST', '/api/panel/logout', { cookie: a, body: {} });
    assert.equal(seen.length, 2);
  } finally {
    await s.done();
  }
});
