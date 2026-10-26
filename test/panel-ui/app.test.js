import { mount, html, settle, click, setValue, submit, button, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { App } from '../../panel/app.js';
import { makeState, fakeApi } from './fixtures.js';

function fakeConnect() {
  const c = { opened: [], closed: 0 };
  c.connect = (opts) => {
    c.opened.push(opts);
    return { close: () => { c.closed++; } };
  };
  return c;
}

const loc = { protocol: 'http:', host: '10.0.0.5:8080' };

function start(apiOverrides = {}) {
  const api = fakeApi({ auth: async () => ({ configured: true, loggedIn: true, lockedUntil: null }), state: async () => makeState(), ...apiOverrides });
  const live = fakeConnect();
  const root = mount(html`<${App} api=${api} connect=${live.connect} location=${loc} />`);
  return { root, api, live };
}

test('password non impostata: istruzioni', async () => {
  const { root } = start({ auth: async () => ({ configured: false, loggedIn: false, lockedUntil: null }) });
  await settle();
  assert.match(text(root), /npm run password/);
});

// Regressione: prima l'API di default veniva ricreata a ogni render e l'effetto su
// [rawApi] ripartiva all'infinito (nel browser vero: richieste di auth senza fine).
test('api di default: un solo mount, una sola chiamata di auth', async () => {
  const prima = globalThis.fetch;
  const chiamate = [];
  globalThis.fetch = async (url) => {
    chiamate.push(String(url));
    return { ok: true, status: 200, json: async () => ({ configured: true, loggedIn: false, lockedUntil: null }) };
  };
  try {
    const live = fakeConnect();
    const root = mount(html`<${App} connect=${live.connect} location=${loc} />`);
    await settle();
    await settle();
    assert.ok(root.querySelector('#password'), 'la schermata di accesso deve apparire');
    assert.deepEqual(chiamate, ['/api/panel/auth']);
  } finally {
    globalThis.fetch = prima;
  }
});

test('accesso: password sbagliata mostra l\'errore; giusta apre le schede e lo stato in diretta', async () => {
  let ok = false;
  const { root, api, live } = start({
    auth: async () => ({ configured: true, loggedIn: false, lockedUntil: null }),
    login: async () => { if (!ok) { const e = new Error('password sbagliata'); e.status = 401; throw e; } return { ok: true }; },
  });
  await settle();
  setValue(root.querySelector('#password'), 'sbagliata-sbagliata', 'input');
  await settle();
  submit(root.querySelector('form.login'));
  await settle();
  assert.match(text(root), /password sbagliata/);
  ok = true;
  setValue(root.querySelector('#password'), 'password-giusta', 'input');
  await settle();
  submit(root.querySelector('form.login'));
  await settle();
  assert.deepEqual(api.calls.filter((c) => c[0] === 'login').map((c) => c[1]), ['sbagliata-sbagliata', 'password-giusta']);
  assert.ok(button(root, 'Opera') && button(root, 'Scene') && button(root, 'Orari') && button(root, 'Stato'));
  assert.equal(live.opened[0].url, 'ws://10.0.0.5:8080/ws?role=panel');
  assert.match(text(root), /Accesa · 100%/);
});

test('schede, stato in diretta, collegamento perso, avvisi con azione', async () => {
  const { root, api, live } = start();
  await settle();
  click(button(root, 'Orari'));
  await settle();
  assert.match(text(root), /Oggi · Normale/);
  click(button(root, 'Opera'));
  live.opened[0].onState(makeState({ opera: { on: false, brightness: null, origin: 'manual-off', until: null, next: null, manual: { off: '2026-10-26T09:00:00.000Z' } } }));
  await settle();
  assert.match(text(root), /Opera spenta a mano dalle 10:00/);
  click(button(root, 'Riaccendi'));
  await settle();
  assert.deepEqual(api.calls.at(-1), ['operaOn']);
  live.opened[0].onStatus('offline');
  await settle();
  assert.match(text(root), /Collegamento al server perso, riprovo/);
  live.opened[0].onStatus('online');
  await settle();
  assert.doesNotMatch(text(root), /Collegamento al server perso/);
});

test('sessione chiusa: 1008 dal WebSocket o 401 da un\'azione riportano all\'accesso', async () => {
  const a = start();
  await settle();
  a.live.opened[0].onStatus('denied');
  await settle();
  assert.ok(a.root.querySelector('form.login'));
  assert.equal(a.live.closed, 1);
  const b = start({ sceneNext: async () => { const e = new Error('accesso richiesto'); e.status = 401; throw e; } });
  await settle();
  click(button(b.root, 'Prossima'));
  await settle();
  assert.ok(b.root.querySelector('form.login'));
});

test('messaggi: compaiono dopo un\'azione', async () => {
  const { root } = start();
  await settle();
  click(button(root, 'Prossima'));
  await settle();
  assert.equal(root.querySelector('.toast').textContent, 'Scena successiva');
});
