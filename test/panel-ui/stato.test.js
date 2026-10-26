import { mount, html, settle, click, setValue, submit, button, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StatoTab } from '../../panel/tabs/stato.js';
import { makeState, fakeApi } from './fixtures.js';

function show(state = makeState(), api = fakeApi()) {
  const notes = [];
  let out = 0;
  const root = mount(html`<${StatoTab} state=${state} api=${api} notify=${(n) => notes.push(n)} onLogout=${() => out++} />`);
  return { root, api, notes, logouts: () => out };
}

test('sezioni tecniche: opera, VX400, Chrome, dati', () => {
  const t = text(show().root);
  assert.match(t, /60 fps, ultimo segnale adesso/);
  assert.match(t, /VX400.*Collegato.*sì/);
  assert.match(t, /Ultima risposta.*adesso/);
  assert.match(t, /Chrome.*In funzione.*sì.*Riavvii recenti.*0/);
  assert.match(t, /widata.*ok.*5 min fa/);
  const off = text(show(makeState({ vx400: { enabled: false, connected: false }, supervisor: { enabled: false, error: null }, renderer: null })).root);
  assert.match(off, /VX400.*non configurato/);
  assert.match(off, /Chrome.*supervisore spento/);
  assert.match(off, /nessun segnale/);
});

test('eventi: più recenti in alto, filtro avvisi ed errori', async () => {
  const { root } = show();
  const list = () => [...root.querySelectorAll('ol.events li')].map((li) => li.textContent);
  assert.match(list()[0], /Chrome non avviato/);
  assert.equal(list().length, 3);
  setValue(root.querySelector('select[aria-label="Filtra gli eventi"]'), 'avvisi');
  await settle();
  assert.equal(list().length, 2);
  setValue(root.querySelector('select[aria-label="Filtra gli eventi"]'), 'errori');
  await settle();
  assert.deepEqual(list().length, 1);
});

test('pattern di prova: app e VX400; VX400 nascosto se non configurato', async () => {
  const { root, api } = show();
  click(button(root, 'columns'));
  click(button(root, 'Nessun pattern'));
  setValue(root.querySelector('input[aria-label="Numero del pattern del VX400"]'), '3', 'input');
  await settle();
  click(button(root, 'Prova sul VX400'));
  click(button(root, 'VX400 normale'));
  await settle();
  assert.deepEqual(api.calls, [['testPattern', 'app', 'columns'], ['testPattern', 'app', null], ['testPattern', 'vx400', 3], ['testPattern', 'vx400', null]]);
  assert.equal(button(show(makeState({ patterns: { vx400: false } })).root, 'Prova sul VX400'), null);
});

test('cambio password ed Esci', async () => {
  const s = show();
  setValue(s.root.querySelector('input[aria-label="Password attuale"]'), 'vecchia-password', 'input');
  setValue(s.root.querySelector('input[aria-label="Nuova password"]'), 'nuova-password-1', 'input');
  await settle();
  submit(s.root.querySelector('form.password'));
  await settle();
  assert.deepEqual(s.api.calls, [['changePassword', 'vecchia-password', 'nuova-password-1']]);
  assert.deepEqual(s.notes.at(-1), { text: 'Password cambiata: le altre sessioni sono state chiuse' });
  click(button(s.root, 'Esci'));
  await settle();
  assert.deepEqual(s.api.calls.at(-1), ['logout']);
  assert.equal(s.logouts(), 1);
});

test('numero del pattern VX400: valido solo un intero da 0 a 255', async () => {
  const { root, api } = show();
  const input = root.querySelector('input[aria-label="Numero del pattern del VX400"]');
  for (const [raw, enabled] of [['', false], ['256', false], ['1.5', false], ['3', true]]) {
    setValue(input, raw, 'input');
    await settle();
    assert.equal(button(root, 'Prova sul VX400').disabled, !enabled, `valore "${raw}"`);
    assert.equal(input.value, raw);
  }
  assert.deepEqual(api.calls, []);
});

test('sorgente mai interrogata: in attesa', () => {
  const state = makeState({ sources: [{ name: 'widata', ok: null, failures: 0, lastSuccess: null, lastError: null }] });
  assert.match(text(show(state).root), /widata in attesa/);
});

test('cambio password fallito: campi conservati ed errore mostrato', async () => {
  const api = fakeApi({ changePassword: async () => { throw new Error('Password attuale errata'); } });
  const s = show(makeState(), api);
  setValue(s.root.querySelector('input[aria-label="Password attuale"]'), 'sbagliata', 'input');
  setValue(s.root.querySelector('input[aria-label="Nuova password"]'), 'nuova-password-1', 'input');
  await settle();
  submit(s.root.querySelector('form.password'));
  await settle();
  assert.deepEqual(s.notes.at(-1), { text: 'Password attuale errata', error: true });
  assert.equal(s.root.querySelector('input[aria-label="Password attuale"]').value, 'sbagliata');
  assert.equal(s.root.querySelector('input[aria-label="Nuova password"]').value, 'nuova-password-1');
  assert.equal(button(s.root, 'Cambia password').disabled, false);
});
