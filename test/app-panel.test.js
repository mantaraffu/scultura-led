import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import WebSocket from 'ws';
import { canReadInternals, canReadSocket, isRendererRequest } from '../server/app.js';
import { createFakeVx400 } from '../server/vx400/fake.js';
import { withPanelApp, SCENE, until, call as callPort } from './helpers/panel-app.js';

const call2 = (port, path) => callPort(port, 'GET', path, { origin: null });

test('pannello nel server: stato completo solo con la sessione', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE } }, async ({ call, login }) => {
    assert.equal((await call('GET', '/api/panel/state')).status, 401);
    const cookie = await login();
    const { status, json } = await call('GET', '/api/panel/state', { cookie });
    assert.equal(status, 200);
    for (const k of ['generatedAt', 'opera', 'today', 'schedule', 'playlist', 'scenes', 'renderer', 'thumbnailAt', 'vx400', 'soft', 'supervisor', 'sources', 'events']) {
      assert.ok(k in json, k);
    }
    assert.equal(json.opera.on, true);
    assert.equal(json.today.program, 'Normale');
    assert.equal(json.schedule.config.default, 'Normale');
    assert.deepEqual(json.scenes.map((s) => s.file), ['a.js']);
    assert.equal(json.playlist.status.scene, 'a.js');
  });
});

test('canReadInternals: da questo computer sì; da fuori solo con una sessione valida', () => {
  const sessions = { check: (t) => (t === 'buona' ? 'k' : null) };
  const req = (address, cookie) => ({ socket: { remoteAddress: address }, headers: cookie ? { cookie } : {} });
  assert.equal(canReadInternals(req('127.0.0.1'), sessions), true);
  assert.equal(canReadInternals(req('::1'), sessions), true);
  assert.equal(canReadInternals(req('192.168.1.20'), sessions), false);
  assert.equal(canReadInternals(req('192.168.1.20', 'scultura_session=buona'), sessions), true);
  assert.equal(canReadInternals(req('192.168.1.20', 'scultura_session=altra'), sessions), false);
});

test('canReadSocket: da questo computer sì; con la sessione solo dalla stessa origine', () => {
  const sessions = { check: (t) => (t === 'buona' ? 'k' : null) };
  const req = (address, headers = {}) => ({ socket: { remoteAddress: address }, headers: { host: 'opera:8080', ...headers } });
  const cookie = 'scultura_session=buona';
  assert.equal(canReadSocket(req('127.0.0.1', { origin: 'http://evil.example' }), sessions), true);
  assert.equal(canReadSocket(req('192.168.1.20', { cookie }), sessions), false); // senza Origin
  assert.equal(canReadSocket(req('192.168.1.20', { cookie, origin: 'http://evil.example' }), sessions), false);
  assert.equal(canReadSocket(req('192.168.1.20', { cookie, origin: 'http://opera:8080' }), sessions), true);
  assert.equal(canReadSocket(req('192.168.1.20', { cookie: 'scultura_session=altra', origin: 'http://opera:8080' }), sessions), false);
  assert.equal(canReadSocket(req('127.0.0.1', { 'x-forwarded-for': '203.0.113.9', cookie, origin: 'https://evil.example' }), sessions), false);
});

test('dietro un proxy (intestazioni inoltrate) non vale la fiducia locale', () => {
  const sessions = { check: (t) => (t === 'buona' ? 'k' : null) };
  const req = (headers) => ({ socket: { remoteAddress: '127.0.0.1' }, headers });
  assert.equal(canReadInternals(req({ 'x-forwarded-for': '203.0.113.9' }), sessions), false);
  assert.equal(canReadInternals(req({ 'cf-connecting-ip': '203.0.113.9' }), sessions), false);
  assert.equal(canReadInternals(req({ 'x-forwarded-for': '203.0.113.9', cookie: 'scultura_session=buona' }), sessions), true);
  assert.equal(isRendererRequest({ ...req({ forwarded: 'for=1.2.3.4' }), url: '/ws?role=renderer' }), false);
  assert.equal(isRendererRequest({ ...req({ host: 'x' }), url: '/ws?role=renderer' }), true);
});

// Codice di chiusura del WebSocket; 'aperto' se non si chiude entro ms.
const closeCode = (ws, ms = 2000) => new Promise((resolve) => {
  const timer = setTimeout(() => { ws.terminate(); resolve('aperto'); }, ms);
  ws.once('close', (c) => { clearTimeout(timer); resolve(c); });
});

const SCENE_PARAMS = "export default { name: 'B', params: { s: { min: 0, max: 1, default: 0.5 } }, draw() {} };\n";

test('spegni e riaccendi; luminosità a mano e ritorno agli orari; valori sbagliati 400', async () => {
  await withPanelApp({}, async ({ call, login }) => {
    const cookie = await login();
    const off = await call('POST', '/api/panel/opera/off', { cookie, body: {} });
    assert.equal(off.status, 200);
    assert.equal(off.json.opera.on, false);
    assert.equal(off.json.opera.origin, 'manual-off');
    assert.equal((await call('GET', '/api/status')).json.display.blackout, true);
    assert.equal((await call('POST', '/api/panel/opera/on', { cookie, body: {} })).json.opera.on, true);
    const b = await call('POST', '/api/panel/brightness', { cookie, body: { value: 0.4 } });
    assert.deepEqual([b.json.opera.origin, b.json.opera.brightness], ['manual-brightness', 0.4]);
    assert.equal((await call('POST', '/api/panel/brightness', { cookie, body: { value: null } })).json.opera.origin, 'program');
    for (const value of [2, -1, 'tanta', undefined]) {
      assert.equal((await call('POST', '/api/panel/brightness', { cookie, body: { value } })).status, 400, String(value));
    }
  });
});

test('prossima scena e scegli: comandi al renderer; scena inesistente 400', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE, 'c.js': SCENE } }, async ({ call, login, renderer }) => {
    const r = await renderer();
    const cookie = await login();
    await call('POST', '/api/panel/scene/next', { cookie, body: {} });
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'b.js'));
    const show = await call('POST', '/api/panel/scene/show', { cookie, body: { scene: 'c.js' } });
    assert.equal(show.json.playlist.shown, true);
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'c.js'));
    const bad = await call('POST', '/api/panel/scene/show', { cookie, body: { scene: 'x.js' } });
    assert.deepEqual([bad.status, bad.json.error], [400, 'scena non trovata: x.js']);
    r.ws.close();
  });
});

test('prova dal vivo: parametri validati sul catalogo, aggiornati dal vivo, fine prova', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE_PARAMS } }, async ({ call, login, renderer }) => {
    const r = await renderer();
    r.ws.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'b.js', name: 'B', params: { s: { min: 0, max: 1, default: 0.5 } } }] }));
    const cookie = await login();
    await until(async () => (await call('GET', '/api/panel/state', { cookie })).json.scenes[1].name === 'B');
    await call('POST', '/api/panel/trial', { cookie, body: { scene: 'b.js', params: { s: 5, x: 1 } } });
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'b.js' && m.params.s === 1 && !('x' in m.params)));
    const again = await call('POST', '/api/panel/trial', { cookie, body: { scene: 'b.js', params: { s: 0.2 } } });
    assert.equal(again.json.playlist.trial.scene, 'b.js');
    await until(() => r.commands().some((m) => m.command === 'params' && m.params.s === 0.2));
    await call('POST', '/api/panel/trial/end', { cookie, body: {} });
    await until(() => r.commands().at(-1).command === 'scene' && r.commands().at(-1).name === 'a.js');
    assert.equal((await call('GET', '/api/panel/state', { cookie })).json.playlist.status.trial, null);
    r.ws.close();
  });
});

test('pattern di test: app al renderer; VX400 non configurato 400; valori sbagliati 400', async () => {
  await withPanelApp({}, async ({ call, login, renderer }) => {
    const r = await renderer();
    const cookie = await login();
    const { json: state } = await call('GET', '/api/panel/state', { cookie });
    assert.ok(state.patterns.app.includes('columns'));
    assert.equal(state.patterns.vx400, false);
    assert.equal((await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'app', pattern: 'columns' } })).status, 200);
    await until(() => r.commands().some((m) => m.command === 'testPattern' && m.name === 'columns'));
    await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'app', pattern: null } });
    await until(() => r.commands().some((m) => m.command === 'testPattern' && m.name === null));
    assert.equal((await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'app', pattern: 'boh' } })).status, 400);
    assert.match((await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'vx400', pattern: 1 } })).json.error, /VX400 non configurato/);
    assert.equal((await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'luna', pattern: 1 } })).status, 400);
    r.ws.close();
  });
});

test('pattern del VX400 col finto: valori, opera spenta, ritorno alla modalità voluta', async () => {
  const fake = createFakeVx400();
  const vxPort = await fake.listen();
  try {
    const vx400Options = { retryMs: 30, maxRetryMs: 100, pingMs: 200, timeoutMs: 200 };
    await withPanelApp({ vx400: { enabled: true, host: '127.0.0.1', port: vxPort }, vx400Options }, async ({ call, login }) => {
      const cookie = await login();
      await until(async () => (await call('GET', '/api/status')).json.vx400.connected);
      const post = (pattern) => call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'vx400', pattern } });
      assert.equal((await call('GET', '/api/panel/state', { cookie })).json.patterns.vx400, true);
      assert.equal((await post(3)).status, 200);
      assert.equal(fake.state.testPattern, 3);
      assert.equal((await post('5')).status, 400);
      assert.equal((await post(300)).status, 400);
      assert.equal((await post(null)).status, 200);
      assert.equal(fake.state.mode, 'normal');
      assert.equal(fake.state.testPattern, null);
      await call('POST', '/api/panel/opera/off', { cookie, body: {} });
      const refused = await post(3);
      assert.equal(refused.status, 400);
      assert.match(refused.json.error, /opera spenta/);
      assert.equal((await post(null)).status, 200);
      assert.equal(fake.state.mode, 'blackout');
    });
  } finally {
    await fake.close();
  }
});

test('opera spenta a mano: prova e pattern app non la riaccendono', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE } }, async ({ call, login, renderer }) => {
    const r = await renderer();
    const cookie = await login();
    await call('POST', '/api/panel/opera/off', { cookie, body: {} });
    assert.equal((await call('POST', '/api/panel/trial', { cookie, body: { scene: 'b.js', params: {} } })).status, 200);
    assert.equal((await call('POST', '/api/panel/test-pattern', { cookie, body: { source: 'app', pattern: 'columns' } })).status, 200);
    await until(() => r.commands().some((m) => m.command === 'testPattern' && m.name === 'columns'));
    assert.equal((await call('GET', '/api/status')).json.display.blackout, true);
    r.ws.close();
  });
});

test('tipi sbagliati: 400; parametri della prova ripuliti', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE_PARAMS, 'c.js': SCENE } }, async ({ call, login, renderer }) => {
    const r = await renderer();
    r.ws.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'b.js', name: 'B', params: { s: { min: 0, max: 1, default: 0.5 } } }] }));
    const cookie = await login();
    await until(async () => (await call('GET', '/api/panel/state', { cookie })).json.scenes.some((s) => s.name === 'B'));
    const post = (path, body) => call('POST', path, { cookie, body });
    assert.equal((await post('/api/panel/brightness', { value: '0.4' })).status, 400);
    assert.equal((await post('/api/panel/scene/show', { scene: 5 })).status, 400);
    assert.equal((await post('/api/panel/scene/show', { scene: {} })).status, 400);
    assert.equal((await post('/api/panel/test-pattern', { source: 'app', pattern: ['columns'] })).status, 400);
    assert.equal((await post('/api/panel/trial', { scene: 'b.js', params: [1, 2] })).status, 200);
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'b.js' && m.params.s === 0.5));
    assert.equal((await post('/api/panel/trial', { scene: 'c.js', params: [1, 2] })).status, 200);
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'c.js' && Object.keys(m.params).length === 0));
    r.ws.close();
  });
});

test('salva la playlist: file in data/ (config/ invariato), applicata subito, parametri validati; contenuto sbagliato 400 e file invariato', async () => {
  const start = { items: [{ scene: 'a.js' }] };
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE_PARAMS }, playlist: start }, async ({ call, login, renderer, configDir, dataDir }) => {
    const r = await renderer();
    r.ws.send(JSON.stringify({ type: 'catalog', scenes: [{ file: 'b.js', params: { s: { min: 0, max: 1, default: 0.5 } } }] }));
    const cookie = await login();
    await until(async () => (await call('GET', '/api/panel/state', { cookie })).json.scenes[1].params.s);
    const saved = await call('PUT', '/api/panel/playlist', {
      cookie, body: { defaultMinutes: 5, items: [{ scene: 'b.js', minutes: 2, params: { s: 9, z: 1 } }, { scene: 'a.js', enabled: false }] },
    });
    assert.equal(saved.status, 200);
    assert.deepEqual(JSON.parse(readFileSync(join(configDir, 'playlist.json'), 'utf8')), start);
    const file = JSON.parse(readFileSync(join(dataDir, 'playlist.json'), 'utf8'));
    assert.deepEqual(file.items[0], { scene: 'b.js', minutes: 2, params: { s: 1 }, enabled: true });
    assert.equal(file.items[1].enabled, false);
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'b.js' && m.params.s === 1));
    const bad = await call('PUT', '/api/panel/playlist', { cookie, body: { items: [{ scene: 'a' }] } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /voce 1: scene/);
    assert.deepEqual(JSON.parse(readFileSync(join(dataDir, 'playlist.json'), 'utf8')), file);
    r.ws.close();
  });
});

test('salva gli orari: file in data/ (config/ invariato), applicati subito, date vecchie tolte; contenuto sbagliato 400', async () => {
  const now = Date.parse('2026-10-25T10:00:00Z');
  const start = { timezone: 'UTC', programs: { Normale: [{ from: '00:00', brightness: 0.5 }] }, default: 'Normale' };
  await withPanelApp({ now: () => now, schedule: start }, async ({ call, login, configDir, dataDir }) => {
    const cookie = await login();
    const body = {
      timezone: 'UTC', latitude: 40.7259, longitude: 8.5557,
      programs: { Normale: [{ from: '00:00', brightness: 0.6 }], Evento: [{ from: '00:00', brightness: 1 }] },
      default: 'Normale', weekdays: { sun: 'Evento' }, dates: { '2026-10-01': 'Evento', '2026-12-31': 'Evento' },
      restartChromeAt: '04:00',
    };
    const saved = await call('PUT', '/api/panel/schedule', { cookie, body });
    assert.equal(saved.status, 200);
    assert.deepEqual(Object.keys(saved.json.schedule.dates), ['2026-12-31']);
    assert.equal(saved.json.opera.program, 'Evento'); // 25/10/2026 è domenica
    assert.deepEqual(JSON.parse(readFileSync(join(configDir, 'schedule.json'), 'utf8')), start);
    const file = JSON.parse(readFileSync(join(dataDir, 'schedule.json'), 'utf8'));
    assert.deepEqual(file.weekdays, { sun: 'Evento' });
    assert.equal((await call('GET', '/api/status')).json.display.brightness, 1);
    const bad = await call('PUT', '/api/panel/schedule', { cookie, body: { ...body, default: 'Boh' } });
    assert.equal(bad.status, 400);
    assert.match(bad.json.error, /default: programma "Boh" inesistente/);
    assert.deepEqual(JSON.parse(readFileSync(join(dataDir, 'schedule.json'), 'utf8')), file);
  });
});

test('WebSocket del pannello: stato subito e poi ogni secondo; senza sessione o da un\'altra origine chiuso (1008)', async () => {
  await withPanelApp({ panelPushMs: 100 }, async ({ port, login }) => {
    const cookie = await login();
    const origin = `http://127.0.0.1:${port}`;
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=panel`, { headers: { cookie, origin } });
    const got = [];
    ws.on('message', (m) => got.push(JSON.parse(m)));
    await until(() => got.length >= 2);
    assert.equal(got[0].type, 'state');
    assert.equal(got[0].state.opera.on, true);
    assert.equal(got[1].type, 'state');
    ws.close();
    // Chiede il pannello senza sessione o da un'altra origine: chiuso, niente ripiego su lettore.
    const anon = new WebSocket(`ws://127.0.0.1:${port}/ws?role=panel`, { headers: { origin } });
    assert.equal(await closeCode(anon), 1008);
    const evil = new WebSocket(`ws://127.0.0.1:${port}/ws?role=panel`, { headers: { cookie, origin: 'http://evil.example' } });
    assert.equal(await closeCode(evil), 1008);
  });
});

test('prova dal vivo: chiusa la pagina del pannello che l\'ha avviata, la playlist riprende', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE } }, async ({ port, call, login, renderer }) => {
    const r = await renderer();
    const cookie = await login();
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=panel`, { headers: { cookie, origin: `http://127.0.0.1:${port}` } });
    await new Promise((resolve) => ws.once('message', resolve));
    await call('POST', '/api/panel/trial', { cookie, body: { scene: 'b.js', params: {} } });
    await until(() => r.commands().some((m) => m.command === 'scene' && m.name === 'b.js'));
    ws.close();
    await until(async () => (await call('GET', '/api/panel/state', { cookie })).json.playlist.status.trial === null);
    await until(() => r.commands().at(-1).name === 'a.js');
    r.ws.close();
  });
});

// Pagina del pannello aperta con il WebSocket: messaggi ricevuti e codice di chiusura.
async function panelSocket(port, cookie) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=panel`, { headers: { cookie, origin: `http://127.0.0.1:${port}` } });
  const got = [];
  const closed = closeCode(ws);
  ws.on('message', (m) => got.push(JSON.parse(m)));
  await until(() => got.length > 0);
  return { ws, got, closed };
}

test('logout: il WebSocket del pannello di quella sessione si chiude (1008)', async () => {
  await withPanelApp({ panelPushMs: 50 }, async ({ port, call, login }) => {
    const cookie = await login();
    const p = await panelSocket(port, cookie);
    await call('POST', '/api/panel/logout', { cookie, body: {} });
    assert.equal(await p.closed, 1008);
  });
});

test('sessione scaduta: il timer del pannello chiude il WebSocket prima di mandare lo stato', async () => {
  const t = { v: Date.parse('2026-10-25T10:00:00Z') };
  await withPanelApp({ panelPushMs: 50, now: () => t.v }, async ({ port, login }) => {
    const p = await panelSocket(port, await login());
    t.v += 31 * 24 * 3600 * 1000;
    assert.equal(await p.closed, 1008);
  });
});

test('cambio password: si chiude il WebSocket delle altre sessioni, resta quello della sessione corrente', async () => {
  await withPanelApp({ panelPushMs: 50 }, async ({ port, call, login }) => {
    const mine = await login();
    const other = await login();
    const a = await panelSocket(port, mine);
    const b = await panelSocket(port, other);
    const res = await call('POST', '/api/panel/password', { cookie: mine, body: { current: 'password-di-prova', next: 'nuova-password-1' } });
    assert.equal(res.status, 200);
    assert.equal(await b.closed, 1008);
    const n = a.got.length;
    await until(() => a.got.length >= n + 2);
    assert.equal(a.ws.readyState, WebSocket.OPEN);
    a.ws.close();
  });
});

test('dopo un riavvio valgono playlist e orari salvati dal pannello (data/), non quelli di config/', async () => {
  const now = Date.parse('2026-10-25T10:00:00Z');
  const schedule = { timezone: 'UTC', programs: { Normale: [{ from: '00:00', brightness: 0.5 }] }, default: 'Normale' };
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE }, playlist: { items: [{ scene: 'a.js' }] }, schedule, now: () => now }, async ({ call, login, makeApp }) => {
    const cookie = await login();
    assert.equal((await call('PUT', '/api/panel/playlist', { cookie, body: { items: [{ scene: 'b.js' }] } })).status, 200);
    const saved = { ...schedule, programs: { Normale: [{ from: '00:00', brightness: 0.7 }] } };
    assert.equal((await call('PUT', '/api/panel/schedule', { cookie, body: saved })).status, 200);
    const again = makeApp();
    try {
      const { port } = await again.start();
      const { json } = await call2(port, '/api/status');
      assert.equal(json.playlist.scene, 'b.js');
      assert.equal(json.playlist.error, null);
      assert.equal(json.display.brightness, 0.7);
      assert.equal(json.schedule.error, null);
    } finally {
      await again.stop();
    }
  });
});

test('copia in data/ non valida: avviso, valgono i file di config/, errore nello stato', async () => {
  const now = Date.parse('2026-10-25T10:00:00Z');
  const schedule = { timezone: 'UTC', programs: { Normale: [{ from: '00:00', brightness: 0.5 }] }, default: 'Normale' };
  await withPanelApp({ scenes: { 'a.js': SCENE, 'b.js': SCENE }, playlist: { items: [{ scene: 'b.js' }] }, schedule, now: () => now }, async ({ dataDir, makeApp }) => {
    writeFileSync(join(dataDir, 'playlist.json'), '{ rotto');
    writeFileSync(join(dataDir, 'schedule.json'), JSON.stringify({ programs: {}, default: 'Boh' }));
    const warnings = [];
    const again = makeApp({ log: { info() {}, warn: (m) => warnings.push(m), error() {} } });
    try {
      const { port } = await again.start();
      const { json } = await call2(port, '/api/status');
      assert.equal(json.playlist.scene, 'b.js');
      assert.match(json.playlist.error, /JSON|Expected|property/);
      assert.equal(json.display.brightness, 0.5);
      assert.match(json.schedule.error, /Boh|programm/);
      assert.ok(warnings.some((w) => /playlist\.json/.test(w)));
      assert.ok(warnings.some((w) => /schedule\.json/.test(w)));
    } finally {
      await again.stop();
    }
  });
});

test('salvataggi senza il contenuto essenziale: 400 e niente scritto', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE } }, async ({ call, login, dataDir }) => {
    const cookie = await login();
    for (const body of [{}, { defaultMinutes: 5 }, { items: 'a.js' }, { items: null }]) {
      const res = await call('PUT', '/api/panel/playlist', { cookie, body });
      assert.deepEqual([res.status, res.json.error], [400, 'playlist: serve items (lista delle voci)'], JSON.stringify(body));
    }
    for (const body of [{}, { timezone: 'UTC' }]) {
      const res = await call('PUT', '/api/panel/schedule', { cookie, body });
      assert.deepEqual([res.status, res.json.error], [400, 'orari: serve programs'], JSON.stringify(body));
    }
    assert.equal(existsSync(join(dataDir, 'playlist.json')), false);
    assert.equal(existsSync(join(dataDir, 'schedule.json')), false);
    // Formato vecchio con bands: ancora accettato.
    const legacy = await call('PUT', '/api/panel/schedule', { cookie, body: { timezone: 'UTC', bands: [{ from: '00:00', brightness: 0.4 }] } });
    assert.equal(legacy.status, 200);
  });
});

test('errore di una richiesta: nel log solo il percorso, mai i parametri (es. il codice del renderer)', async () => {
  const warnings = [];
  const log = { info() {}, warn: (m) => warnings.push(m), error() {}, events: () => { throw new Error('rotto'); } };
  await withPanelApp({ log }, async ({ port }) => {
    const res = await callPort(port, 'GET', '/api/status?role=renderer&token=SEGRETO123', { origin: null });
    assert.equal(res.status, 500);
    const line = warnings.find((w) => /rotto/.test(w));
    assert.match(line, /\/api\/status/);
    assert.doesNotMatch(warnings.join('\n'), /SEGRETO123|token=/);
  });
});

test('risposte JSON del server: cache-control no-store (anche il 401 delle letture interne)', async () => {
  await withPanelApp({}, async ({ port }) => {
    const denied = await new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, path: '/api/status', headers: { 'x-forwarded-for': '203.0.113.9' } }, (res) => {
        res.resume();
        res.on('end', () => resolve(res));
      });
      req.on('error', reject);
      req.end();
    });
    assert.equal(denied.statusCode, 401);
    assert.equal(denied.headers['cache-control'], 'no-store');
    for (const path of ['/api/status', '/api/data', '/api/scenes', '/non-esiste']) {
      const res = await callPort(port, 'GET', path, { origin: null });
      assert.equal(res.headers['cache-control'], 'no-store', path);
      assert.match(res.headers['content-type'], /application\/json/, path);
    }
  });
});
