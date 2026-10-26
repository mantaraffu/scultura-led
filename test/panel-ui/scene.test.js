import { mount, html, settle, click, setValue, setChecked, button, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SceneTab } from '../../panel/tabs/scene.js';
import { makeState, fakeApi } from './fixtures.js';

function show(state, api = fakeApi()) {
  const notes = [];
  const root = mount(html`<${SceneTab} state=${state} api=${api} notify=${(n) => notes.push(n)} delayMs=${0} />`);
  return { root, api, notes };
}

const items = (root) => [...root.querySelectorAll('ol.playlist > li')];

test('playlist: nomi dal catalogo, minuti, attiva; Salva compare solo con modifiche', async () => {
  const { root, api, notes } = show(makeState());
  assert.deepEqual(items(root).map((li) => li.querySelector('.name').textContent), ['Barre dei sensori', 'Orbita']);
  assert.equal(button(root, 'Salva'), null);
  setValue(root.querySelector('input[aria-label="Minuti per Orbita"]'), '8');
  setChecked(items(root)[0].querySelector('input[role="switch"]'), false);
  await settle();
  click(button(root, 'Salva'));
  await settle();
  assert.deepEqual(api.calls, [['savePlaylist', {
    defaultMinutes: 5,
    items: [
      { scene: 'barre.js', minutes: 5, params: { pulse: 0.3 }, enabled: false },
      { scene: 'orbita.js', minutes: 8, params: {}, enabled: true },
    ],
  }]]);
  assert.deepEqual(notes, [{ text: 'Playlist salvata' }]);
});

test('riordino con le frecce, togli, aggiungi; Annulla torna alla playlist del server', async () => {
  const { root, api } = show(makeState());
  click(items(root)[1].querySelector('button[aria-label="Sposta su"]'));
  await settle();
  assert.equal(items(root)[0].querySelector('.name').textContent, 'Orbita');
  click(items(root)[0].querySelector('button[aria-label="Togli Orbita"]'));
  await settle();
  setValue(root.querySelector('select[aria-label="Aggiungi una scena"]'), 'orbita.js');
  await settle();
  assert.deepEqual(items(root).map((li) => li.querySelector('.name').textContent), ['Barre dei sensori', 'Orbita']);
  assert.equal(root.querySelectorAll('input[aria-label="Minuti per Orbita"]')[0].value, '5'); // nuova voce: minuti predefiniti
  click(button(root, 'Annulla'));
  await settle();
  assert.equal(root.querySelector('input[aria-label="Minuti per Orbita"]').value, '3');
  assert.deepEqual(api.calls, []);
});

test('playlist vuota: spiegazione', () => {
  const { root } = show(makeState({ playlist: { config: { items: [] } } }));
  assert.match(text(root), /girano tutte le scene in ordine alfabetico, 5 minuti ciascuna/);
});

test('prova dal vivo: parametri mandati all\'opera, poi salvati nella voce', async () => {
  const { root, api, notes } = show(makeState());
  click(items(root)[0].querySelector('button.name'));
  await settle();
  assert.deepEqual(api.calls, [['trial', 'barre.js', { pulse: 0.3 }]]);
  assert.match(text(root), /Prova: Barre dei sensori/);
  setValue(root.querySelector('#param-pulse'), '0.8', 'input');
  await settle();
  assert.deepEqual(api.calls.at(-1), ['trial', 'barre.js', { pulse: 0.8 }]);
  click(button(root, 'Salva nella playlist'));
  await settle();
  assert.deepEqual(api.calls.slice(-2), [
    ['trialEnd'],
    ['savePlaylist', { defaultMinutes: 5, items: [
      { scene: 'barre.js', minutes: 5, params: { pulse: 0.8 }, enabled: true },
      { scene: 'orbita.js', minutes: 3, params: {}, enabled: true },
    ] }],
  ]);
  assert.deepEqual(notes.at(-1), { text: 'Playlist salvata' });
  assert.doesNotMatch(text(root), /Prova:/);
});

test('prova annullata; riquadro chiuso se la prova finisce sul server; scena senza parametri', async () => {
  const state = makeState();
  const api = fakeApi();
  const notes = [];
  const root = mount(html`<${SceneTab} state=${state} api=${api} notify=${(n) => notes.push(n)} delayMs=${0} />`);
  click(items(root)[1].querySelector('button.name'));
  await settle();
  assert.match(text(root), /Questa scena non ha parametri regolabili|Velocità/);
  click(button(root, 'Annulla la prova'));
  await settle();
  assert.deepEqual(api.calls.at(-1), ['trialEnd']);
  assert.doesNotMatch(text(root), /Prova:/);

  // La prova finisce sul server (scaduta): il riquadro si chiude da solo.
  const { render } = await import('#preact');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const trialState = makeState({ playlist: { status: { trial: { scene: 'barre.js', params: {}, endsAt: '2026-10-26T10:05:00.000Z' } } } });
  const draw = (st) => render(html`<${SceneTab} state=${st} api=${fakeApi()} notify=${() => {}} delayMs=${0} />`, host);
  draw(makeState());
  click(items(host)[0].querySelector('button.name'));
  await settle();
  draw(trialState);
  await settle();
  assert.match(text(host), /Prova: Barre/);
  draw(makeState());
  await settle();
  assert.doesNotMatch(text(host), /Prova:/);
  render(null, host);
  const noParams = makeState({ scenes: [{ file: 'barre.js', name: 'Barre', params: {} }, { file: 'orbita.js', name: 'Orbita', params: {} }] });
  const r3 = mount(html`<${SceneTab} state=${noParams} api=${fakeApi()} notify=${() => {}} delayMs=${0} />`);
  click(items(r3)[0].querySelector('button.name'));
  await settle();
  assert.match(text(r3), /Questa scena non ha parametri regolabili/);
});

test('durante la prova i controlli della playlist sono bloccati e non c\'è Salva', async () => {
  const { root } = show(makeState());
  setValue(root.querySelector('input[aria-label="Minuti per Orbita"]'), '8');
  await settle();
  assert.ok(button(root, 'Salva'));
  click(items(root)[0].querySelector('button.name'));
  await settle();
  assert.match(text(root), /Chiudi la prova per modificare la playlist/);
  assert.equal(button(root, 'Salva'), null);
  for (const li of items(root)) {
    assert.equal(li.querySelector('input[type="number"]').disabled, true);
    assert.equal(li.querySelector('input[role="switch"]').disabled, true);
    for (const b of li.querySelectorAll('.order button')) assert.equal(b.disabled, true);
  }
  assert.equal(root.querySelector('select[aria-label="Aggiungi una scena"]').disabled, true);
});

test('salvataggio fallito dopo la prova: errore, parametri nella bozza, Salva ritenta', async () => {
  let fail = true;
  const api = fakeApi({ savePlaylist: async () => { if (fail) throw new Error('Server non raggiungibile'); return { ok: true }; } });
  const { root, notes } = show(makeState(), api);
  click(items(root)[0].querySelector('button.name'));
  await settle();
  setValue(root.querySelector('#param-pulse'), '0.8', 'input');
  await settle();
  click(button(root, 'Salva nella playlist'));
  await settle();
  assert.deepEqual(notes.at(-1), { text: 'Server non raggiungibile', error: true });
  assert.doesNotMatch(text(root), /Prova:/);
  assert.ok(button(root, 'Salva'));
  fail = false;
  click(button(root, 'Salva'));
  await settle();
  const last = api.calls.at(-1);
  assert.equal(last[0], 'savePlaylist');
  assert.deepEqual(last[1].items[0].params, { pulse: 0.8 });
});

test('i parametri ravvicinati fanno una sola chiamata di prova, con l\'ultimo valore', async () => {
  const api = fakeApi();
  const root = mount(html`<${SceneTab} state=${makeState()} api=${api} notify=${() => {}} delayMs=${20} />`);
  click(items(root)[0].querySelector('button.name'));
  await settle();
  const before = api.calls.length;
  setValue(root.querySelector('#param-pulse'), '0.5', 'input');
  setValue(root.querySelector('#param-pulse'), '0.9', 'input');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(api.calls.length, before + 1);
  assert.deepEqual(api.calls.at(-1), ['trial', 'barre.js', { pulse: 0.9 }]);
});

test('il riquadro resta aperto se il server non ha mai confermato la prova', async () => {
  const { render } = await import('#preact');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const draw = (st) => render(html`<${SceneTab} state=${st} api=${fakeApi()} notify=${() => {}} delayMs=${0} />`, host);
  draw(makeState());
  click(items(host)[0].querySelector('button.name'));
  await settle();
  draw(makeState());
  await settle();
  assert.match(text(host), /Prova: Barre/);
  render(null, host);
});

test('aprendo la prova il riquadro va in vista; il suggerimento c\'è solo con voci nella playlist', async () => {
  const proto = window.HTMLElement.prototype;
  const scrolled = [];
  proto.scrollIntoView = function scrollIntoView(opts) { scrolled.push([this, opts]); };
  try {
    const { root } = show(makeState());
    assert.match(text(root), /Tocca il nome di una scena/);
    assert.deepEqual(scrolled, []);
    click(items(root)[1].querySelector('.name'));
    await settle();
    assert.equal(scrolled.length, 1);
    assert.match(scrolled[0][0].textContent, /Prova: Orbita/);
    assert.deepEqual(scrolled[0][1], { block: 'start', behavior: 'smooth' });
  } finally {
    delete proto.scrollIntoView;
  }
  const empty = show(makeState({ playlist: { config: { items: [] } } }));
  assert.doesNotMatch(text(empty.root), /Tocca il nome di una scena/);
});
