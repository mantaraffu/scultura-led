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
