import { mount, html, settle, click, setValue, button, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OperaTab } from '../../panel/tabs/opera.js';
import { makeState, fakeApi } from './fixtures.js';

function show(state, api = fakeApi()) {
  const notes = [];
  const root = mount(html`<${OperaTab} state=${state} api=${api} notify=${(n) => notes.push(n)} />`);
  return { root, api, notes };
}

test('anteprima, frase dello stato, scena corrente e tempo rimasto', () => {
  const { root } = show(makeState());
  assert.match(root.querySelector('img').getAttribute('src'), /^\/api\/panel\/thumbnail\?t=2026-10-26T09%3A59%3A58\.000Z$/);
  assert.match(text(root), /Accesa · 100% · fino alle 17:31, poi 40%/);
  assert.match(text(root), /Scena: Barre dei sensori/);
  assert.match(text(root), /ancora 3 min/);
  assert.match(text(show(makeState({ thumbnailAt: null })).root), /Anteprima non ancora disponibile/);
  const trial = makeState({ playlist: { status: { trial: { scene: 'orbita.js', params: {}, endsAt: '2026-10-26T10:05:00.000Z' } } } });
  assert.match(text(show(trial).root), /Scena: Orbita \(in prova\)/);
});

test('spegnere chiede conferma; con l\'opera spenta c\'è "Riaccendi" senza conferma', async () => {
  const { root, api, notes } = show(makeState());
  click(button(root, "Spegni l'opera"));
  await settle();
  assert.deepEqual(api.calls, []);
  click(button(root, "Sì, spegni l'opera"));
  await settle();
  assert.deepEqual(api.calls, [['operaOff']]);
  assert.deepEqual(notes, [{ text: 'Opera spenta' }]);
  const off = makeState({ opera: { on: false, brightness: null, origin: 'manual-off', until: null, next: null, manual: { off: '2026-10-26T09:00:00.000Z' } } });
  const s = show(off);
  click(button(s.root, "Riaccendi l'opera"));
  await settle();
  assert.deepEqual(s.api.calls, [['operaOn']]);
  assert.equal(s.root.querySelector('#luminosita').disabled, true);
});

test('luminosità: mandata al rilascio; "Torna agli orari" solo con la luminosità a mano', async () => {
  const { root, api } = show(makeState());
  const slider = root.querySelector('#luminosita');
  assert.equal(slider.value, '100');
  assert.equal(button(root, 'Torna agli orari'), null);
  setValue(slider, '60', 'input');
  await settle();
  assert.match(text(root), /Luminosità 60%/);
  assert.deepEqual(api.calls, []);
  setValue(slider, '60', 'change');
  await settle();
  assert.deepEqual(api.calls, [['brightness', 0.6]]);
  const manual = show(makeState({ opera: { origin: 'manual-brightness', brightness: 0.6, manual: { brightness: { value: 0.6, until: null } } } }));
  click(button(manual.root, 'Torna agli orari'));
  await settle();
  assert.deepEqual(manual.api.calls, [['brightness', null]]);
});

test('prossima scena e scegli una scena; un errore del server diventa un messaggio', async () => {
  const api = fakeApi({ sceneShow: async () => { const e = new Error('scena non trovata: orbita.js'); e.status = 400; throw e; } });
  const { root, notes } = show(makeState(), api);
  click(button(root, 'Prossima'));
  await settle();
  setValue(root.querySelector('select[aria-label="Scegli una scena"]'), 'orbita.js');
  await settle();
  assert.deepEqual(api.calls, [['sceneNext'], ['sceneShow', 'orbita.js']]);
  assert.deepEqual(notes.at(-1), { text: 'scena non trovata: orbita.js', error: true });
});

test('con l\'opera spenta l\'etichetta della luminosità non ha numero', () => {
  const off = makeState({ opera: { on: false, brightness: null, origin: 'manual-off', until: null, next: null, manual: { off: '2026-10-26T09:00:00.000Z' } } });
  assert.equal(show(off).root.querySelector('label[for="luminosita"]').textContent.trim(), 'Luminosità');
  assert.equal(show(makeState()).root.querySelector('label[for="luminosita"]').textContent.trim(), 'Luminosità 100%');
});
