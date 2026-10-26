import { mount, html, settle, click, setValue, submit, button, buttonLike, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OrariTab } from '../../panel/tabs/orari.js';
import { makeState, fakeApi } from './fixtures.js';

function show(state = makeState(), api = fakeApi()) {
  const notes = [];
  const root = mount(html`<${OrariTab} state=${state} api=${api} notify=${(n) => notes.push(n)} />`);
  return { root, api, notes };
}

const day = (root, label) => root.querySelector(`button[aria-label^="${label}"]`);

test('oggi: programma, alba e tramonto, barra delle 24 ore; calendario del mese di oggi', () => {
  const { root } = show();
  assert.match(text(root), /Oggi · Normale/);
  assert.match(text(root), /Alba 06:50 · tramonto 17:31/);
  assert.ok(root.querySelectorAll('.bar span').length >= 3);
  assert.match(text(root), /ottobre 2026/);
  assert.ok(day(root, 'lunedì 26: Normale'));
  assert.ok(day(root, 'lunedì 26').classList.contains('today'));
});

test('calendario: un giorno su un altro programma, poi Salva', async () => {
  const { root, api, notes } = show();
  click(day(root, 'sabato 31'));
  await settle();
  click(button(root, 'Evento'));
  click(button(root, 'Applica'));
  await settle();
  assert.ok(day(root, 'sabato 31: Evento'));
  click(button(root, 'Salva'));
  await settle();
  assert.equal(api.calls[0][0], 'saveSchedule');
  assert.deepEqual(api.calls[0][1].dates, { '2026-10-31': 'Evento' });
  assert.deepEqual(notes, [{ text: 'Orari salvati' }]);
});

test('calendario: tutte le domeniche; mese successivo', async () => {
  const { root, api } = show();
  click(day(root, 'domenica 25'));
  await settle();
  click(button(root, 'Evento'));
  click(button(root, 'tutte le domeniche'));
  click(button(root, 'Applica'));
  await settle();
  click(root.querySelector('button[aria-label="Mese successivo"]'));
  await settle();
  assert.match(text(root), /novembre 2026/);
  assert.ok(day(root, 'domenica 1: Evento'));
  click(button(root, 'Salva'));
  await settle();
  assert.deepEqual(api.calls[0][1].weekdays, { sun: 'Evento' });
});

test('programmi: nuovo, modifica di un cambio, eliminare il predefinito non si può', async () => {
  const { root, api, notes } = show();
  click(button(root, 'Programmi'));
  await settle();
  assert.match(text(root), /Normale.*predefinito/);
  click(root.querySelector('button[aria-label="Elimina Normale"]'));
  await settle();
  assert.match(notes.at(-1).text, /predefinito/);
  setValue(root.querySelector('input[aria-label="Nome del nuovo programma"]'), 'Festa', 'input');
  submit(root.querySelector('form.new-program'));
  await settle();
  assert.match(text(root), /Programma "Festa"/);
  const levels = root.querySelectorAll('select[aria-label="Luminosità"]');
  setValue(levels[0], 'spenta');
  await settle();
  click(buttonLike(root, 'aggiungi un cambio'));
  await settle();
  click(button(root, 'Salva'));
  await settle();
  const saved = api.calls[0][1];
  assert.equal(saved.programs.Festa[0].blackout, true);
  assert.equal(saved.programs.Festa.length, 4);
  assert.deepEqual(saved.programs.Normale, makeState().schedule.config.programs.Normale);
});

test('modifica di un cambio: ora, alba con scarto; errore del server mostrato', async () => {
  const api = fakeApi({ saveSchedule: async () => { const e = new Error('orari: programma "Normale", cambio 1: from deve essere "HH:MM"'); e.status = 400; throw e; } });
  const { root, notes } = show(makeState(), api);
  click(button(root, 'Programmi'));
  await settle();
  click(root.querySelector('button[aria-label="Modifica Normale"]'));
  await settle();
  setValue(root.querySelectorAll('input[aria-label="Ora"]')[0], '08:15');
  await settle();
  setValue(root.querySelectorAll('select[aria-label="Quando"]')[0], 'sunrise');
  await settle();
  setValue(root.querySelector('input[aria-label="Minuti di scarto"]'), '-15');
  await settle();
  click(button(root, 'Salva'));
  await settle();
  assert.equal(api.calls[0][1].programs.Normale[0].from, 'sunrise-15');
  assert.equal(notes.at(-1).error, true);
  assert.ok(button(root, 'Salva'), 'la bozza resta dopo un errore');
});

test('il programma in modifica sparisce dal server: si torna all\'elenco, non una pagina vuota', async () => {
  const { render } = await import('#preact');
  const host = document.createElement('div');
  document.body.appendChild(host);
  const draw = (st) => render(html`<${OrariTab} state=${st} api=${fakeApi()} notify=${() => {}} />`, host);
  draw(makeState());
  click(button(host, 'Programmi'));
  await settle();
  click(host.querySelector('button[aria-label="Modifica Evento"]'));
  await settle();
  assert.match(text(host), /Programma "Evento"/);
  const gone = makeState();
  delete gone.schedule.config.programs.Evento;
  draw(gone);
  await settle();
  assert.match(text(host), /Normale.*predefinito/);
  assert.ok(host.querySelector('form.new-program'));
  render(null, host);
});

test('rinominare e salvare: dopo il salvataggio la vista resta usabile', async () => {
  const { root, api } = show();
  click(button(root, 'Programmi'));
  await settle();
  click(root.querySelector('button[aria-label="Modifica Evento"]'));
  await settle();
  setValue(root.querySelector('input[aria-label="Nome del programma"]'), 'Festa');
  await settle();
  assert.match(text(root), /Programma "Festa"/);
  click(button(root, 'Salva'));
  await settle();
  assert.ok(api.calls[0][1].programs.Festa);
  assert.ok(root.querySelector('form.new-program'), 'torna all\'elenco dei programmi');
});

test('un\'ora vuota è ignorata; uno scarto di 2.5 minuti diventa 3', async () => {
  const { root, api } = show();
  click(button(root, 'Programmi'));
  await settle();
  click(root.querySelector('button[aria-label="Modifica Normale"]'));
  await settle();
  setValue(root.querySelectorAll('input[aria-label="Ora"]')[0], '');
  await settle();
  assert.equal(button(root, 'Salva'), null, 'nessuna modifica');
  setValue(root.querySelectorAll('select[aria-label="Quando"]')[0], 'sunrise');
  await settle();
  setValue(root.querySelector('input[aria-label="Minuti di scarto"]'), '2.5');
  await settle();
  click(button(root, 'Salva'));
  await settle();
  assert.equal(api.calls[0][1].programs.Normale[0].from, 'sunrise+3');
});
