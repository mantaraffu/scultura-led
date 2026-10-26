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

test('accesso: password sbagliata mostra l\'errore; giusta apre le schede e lo stato in diretta', async () => {
  let ok = false;
  const { root, api, live } = start({
    auth: async () => ({ configured: true, loggedIn: false, lockedUntil: null }),
    login: async () => { if (!ok) { const e = new Error('password sbagliata'); e.status = 401; throw e; } return { ok: true }; },
  });
  await settle();
  setValue(root.querySelector('#password'), 'sbagliata-sbagliata', 'input');
  submit(root.querySelector('form.login'));
  await settle();
  assert.match(text(root), /password sbagliata/);
  ok = true;
  setValue(root.querySelector('#password'), 'password-giusta', 'input');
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

test('dopo collegamento perso e sessione chiusa, un nuovo accesso non mostra l\'avviso di collegamento', async () => {
  let loggedIn = true;
  const { root, live } = start({
    auth: async () => ({ configured: true, loggedIn, lockedUntil: null }),
    login: async () => ({ ok: true }),
  });
  await settle();
  live.opened[0].onStatus('offline');
  await settle();
  assert.match(text(root), /Collegamento al server perso/);
  live.opened[0].onStatus('denied');
  await settle();
  setValue(root.querySelector('#password'), 'password-giusta', 'input');
  submit(root.querySelector('form.login'));
  await settle();
  assert.ok(button(root, 'Opera'));
  assert.doesNotMatch(text(root), /Collegamento al server perso/);
});

// Senza `api`: il pannello usa le richieste vere, qui su un fetch finto.
function fakeFetch() {
  const f = async (path, init = {}) => {
    f.calls.push([init.method ?? 'GET', path]);
    if (f.fail) throw new TypeError('Failed to fetch');
    const reply = (body) => ({ ok: true, status: 200, json: async () => body });
    if (path === '/api/panel/auth') return reply({ configured: true, loggedIn: true, lockedUntil: null });
    if (path === '/api/panel/state') return reply(makeState());
    return reply({ ok: true });
  };
  f.calls = [];
  f.fail = false;
  return f;
}

async function withFetch(fn) {
  const saved = globalThis.fetch;
  const f = fakeFetch();
  globalThis.fetch = f;
  try {
    await fn(f);
  } finally {
    globalThis.fetch = saved;
  }
}

const startLive = (props = {}) => {
  const live = fakeConnect();
  const root = mount(html`<${App} connect=${live.connect} location=${loc} ...${props} />`);
  return { root, live };
};

test('senza api: l\'accesso si chiede una volta sola, anche con molti aggiornamenti in diretta', () => withFetch(async (f) => {
  const { root, live } = startLive();
  await settle();
  for (let i = 0; i < 4; i++) {
    live.opened[0].onState(makeState());
    await settle();
  }
  assert.equal(f.calls.filter(([, p]) => p === '/api/panel/auth').length, 1);
  assert.equal(live.opened.length, 1);
  assert.ok(button(root, 'Opera'));
}));

test('senza api: server irraggiungibile mostra il collegamento perso, non il form di accesso; messaggio con la maiuscola', () => withFetch(async (f) => {
  const { root, live } = startLive();
  await settle();
  f.fail = true;
  live.opened[0].onStatus('offline');
  await settle();
  live.opened[0].onState(makeState());
  await settle();
  assert.match(text(root), /Collegamento al server perso/);
  assert.equal(root.querySelector('form.login'), null);
  click(button(root, 'Prossima'));
  await settle();
  assert.match(root.querySelector('.toast').textContent, /^Server non raggiungibile/);
}));

test('il messaggio sparisce dopo il tempo previsto anche con aggiornamenti in mezzo', () => withFetch(async () => {
  const { root, live } = startLive({ toastMs: 30 });
  await settle();
  click(button(root, 'Prossima'));
  await settle();
  assert.equal(root.querySelector('.toast').textContent, 'Scena successiva');
  for (let i = 0; i < 6; i++) {
    live.opened[0].onState(makeState());
    await new Promise((r) => setTimeout(r, 10));
  }
  await settle();
  assert.equal(root.querySelector('.toast'), null);
}));

test('cambiare scheda non perde la bozza degli orari', () => withFetch(async () => {
  const { root } = startLive();
  await settle();
  click(button(root, 'Orari'));
  await settle();
  click(root.querySelector('button[aria-label^="sabato 31"]'));
  await settle();
  click(button(root, 'Evento'));
  click(button(root, 'Applica'));
  await settle();
  assert.ok(button(root, 'Salva'));
  click(button(root, 'Opera'));
  await settle();
  click(button(root, 'Orari'));
  await settle();
  assert.ok(button(root, 'Salva'));
  assert.ok(root.querySelector('button[aria-label^="sabato 31: Evento"]'));
}));

test('avviso dell\'immagine di prova: "Togli" la toglie', async () => {
  const { root, api } = start({ state: async () => makeState({ renderer: { testPattern: 'columns' } }) });
  await settle();
  assert.match(text(root), /Sull'opera c'è un'immagine di prova/);
  click(button(root, 'Togli'));
  await settle();
  assert.deepEqual(api.calls.at(-1), ['testPattern', 'app', null]);
  assert.equal(root.querySelector('.toast').textContent, 'Immagine di prova tolta');
});
