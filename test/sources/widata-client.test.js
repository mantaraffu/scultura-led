import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createWidataClient } from '../../server/sources/widata/client.js';

const BASE = 'https://api.test/production';
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

// Finto server: conta le chiamate e risponde secondo `routes`.
function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    const path = url.replace(BASE, '');
    calls.push({ path, method: init.method ?? 'GET', auth: init.headers?.authorization, body: init.body });
    return routes(path, init, calls);
  };
  return { fn, calls };
}

let logins = 0;
const tokens = (n) => ({ access_token: `A${n}`, token_type: 'bearer', expires_in: 3600, refresh_token: `R${n}` });

test('primo accesso: login e poi GET con il token', async () => {
  const f = fakeFetch((path) => (path === '/oauth/login' ? json(200, tokens(1)) : json(200, { ok: true })));
  const client = createWidataClient({ baseUrl: BASE, email: 'e', password: 'p', fetch: f.fn });
  assert.deepEqual(await client.get('/stations/env'), { ok: true });
  assert.equal(f.calls[0].path, '/oauth/login');
  assert.deepEqual(JSON.parse(f.calls[0].body), { email: 'e', password: 'p' });
  assert.equal(f.calls[1].auth, 'Bearer A1');
});

test('token scaduto: rinnovo con il refresh token', async () => {
  let t = 0;
  const f = fakeFetch((path) => {
    if (path === '/oauth/login') return json(200, tokens(1));
    if (path === '/oauth/token/refresh') return json(200, tokens(2));
    return json(200, {});
  });
  const client = createWidataClient({ baseUrl: BASE, email: 'e', password: 'p', fetch: f.fn, now: () => t });
  await client.get('/x');
  t = 3600 * 1000;
  await client.get('/x');
  const refresh = f.calls.find((c) => c.path === '/oauth/token/refresh');
  assert.deepEqual(JSON.parse(refresh.body), { refresh_token: 'R1' });
  assert.equal(f.calls.at(-1).auth, 'Bearer A2');
});

test('rinnovo rifiutato: nuovo login', async () => {
  let t = 0;
  logins = 0;
  const f = fakeFetch((path) => {
    if (path === '/oauth/login') return json(200, tokens(++logins));
    if (path === '/oauth/token/refresh') return json(401, {});
    return json(200, {});
  });
  const client = createWidataClient({ baseUrl: BASE, email: 'e', password: 'p', fetch: f.fn, now: () => t });
  await client.get('/x');
  t = 3600 * 1000;
  await client.get('/x');
  assert.equal(logins, 2);
  assert.equal(f.calls.at(-1).auth, 'Bearer A2');
});

test('401 su una GET: nuovo login e un solo nuovo tentativo', async () => {
  logins = 0;
  let denied = false;
  const f = fakeFetch((path) => {
    if (path === '/oauth/login') return json(200, tokens(++logins));
    if (!denied) { denied = true; return json(401, {}); }
    return json(200, { ok: 1 });
  });
  const client = createWidataClient({ baseUrl: BASE, email: 'e', password: 'p', fetch: f.fn });
  assert.deepEqual(await client.get('/x'), { ok: 1 });
  assert.equal(logins, 2);
});

test('login rifiutato o errore del server: eccezione con lo status', async () => {
  const bad = fakeFetch(() => json(403, {}));
  const c1 = createWidataClient({ baseUrl: BASE, email: 'e', password: 'p', fetch: bad.fn });
  await assert.rejects(c1.get('/x'), /login.*403/);

  const down = fakeFetch((path) => (path === '/oauth/login' ? json(200, tokens(1)) : json(500, {})));
  const c2 = createWidataClient({ baseUrl: BASE, email: 'e', password: 'p', fetch: down.fn });
  await assert.rejects(c2.get('/stations/env'), /500.*\/stations\/env/);
});
