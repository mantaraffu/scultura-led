import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, guarded, ApiError } from '../../panel/api.js';

function fakeFetch(handler) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push([url, init]);
    const { status = 200, body = { ok: true }, raw } = handler(url, init) ?? {};
    return { ok: status >= 200 && status < 300, status, json: async () => (raw !== undefined ? JSON.parse(raw) : body) };
  };
  return { calls, fetchImpl };
}

test('azioni: POST con corpo JSON (anche vuoto) e credenziali della stessa origine', async () => {
  const f = fakeFetch(() => ({}));
  const api = createApi({ fetchImpl: f.fetchImpl });
  await api.operaOff();
  assert.deepEqual(f.calls[0], ['/api/panel/opera/off', {
    method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: '{}',
  }]);
  await api.brightness(null);
  assert.equal(f.calls[1][1].body, '{"value":null}');
  await api.trial('a.js', { s: 1 });
  assert.deepEqual([f.calls[2][0], f.calls[2][1].body], ['/api/panel/trial', '{"scene":"a.js","params":{"s":1}}']);
  await api.testPattern('vx400', 3);
  assert.equal(f.calls[3][1].body, '{"source":"vx400","pattern":3}');
  await api.savePlaylist({ items: [] });
  assert.deepEqual([f.calls[4][0], f.calls[4][1].method], ['/api/panel/playlist', 'PUT']);
  await api.saveSchedule({ programs: {} });
  assert.deepEqual([f.calls[5][0], f.calls[5][1].method], ['/api/panel/schedule', 'PUT']);
  await api.state();
  assert.deepEqual(f.calls[6], ['/api/panel/state', { method: 'GET', credentials: 'same-origin', headers: {} }]);
  await api.changePassword('vecchia-password', 'nuova-password');
  assert.equal(f.calls[7][1].body, '{"current":"vecchia-password","next":"nuova-password"}');
});

test('errori: messaggio del server, codice; server irraggiungibile; risposta non JSON', async () => {
  const api = createApi({ fetchImpl: fakeFetch(() => ({ status: 400, body: { error: 'scena non trovata: x.js' } })).fetchImpl });
  await assert.rejects(api.sceneShow('x.js'), (err) => err instanceof ApiError && err.status === 400 && err.message === 'scena non trovata: x.js');
  const down = createApi({ fetchImpl: async () => { throw new TypeError('fetch failed'); } });
  await assert.rejects(down.state(), (err) => err.status === 0 && /non raggiungibile/.test(err.message));
  const html = createApi({ fetchImpl: fakeFetch(() => ({ status: 502, raw: '<html>' })).fetchImpl });
  await assert.rejects(html.state(), (err) => err.status === 502 && err.message === 'errore 502 dal server');
});

test('guarded: 401 avvisa e rilancia; gli altri errori no', async () => {
  let out = 0;
  const api = guarded(createApi({ fetchImpl: fakeFetch((url) => (url.endsWith('state') ? { status: 401, body: { error: 'accesso richiesto' } } : { status: 500, body: { error: 'errore interno' } })).fetchImpl }), () => out++);
  await assert.rejects(api.state(), (err) => err.status === 401);
  await assert.rejects(api.operaOn(), (err) => err.status === 500);
  assert.equal(out, 1);
});
