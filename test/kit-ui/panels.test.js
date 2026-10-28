import './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mount, unmount, html, settle, click, setValue, setChecked, button, buttonLike, text } from './dom.js';
import { ParamsPanel } from '../../kit/panels/params.js';
import { DataPanel } from '../../kit/panels/data.js';
import { TimePanel } from '../../kit/panels/time.js';
import { FlatPanel } from '../../kit/panels/flat.js';
import { createEditor } from '../../kit/editor.js';
import { resolveLayout } from '#shared/layout.js';
import { METRICS, fakeSim } from './fixtures.js';

test('parametri: tutti i tipi e callback', async () => {
  const changes = [];
  const params = {
    velocita: { type: 'number', label: 'Velocità', min: 0, max: 2, step: 0.1, default: 0.5 },
    colore: { type: 'color', label: 'Colore', default: '#ff0000' },
    acceso: { type: 'boolean', label: 'Acceso', default: true },
    modo: { type: 'choice', label: 'Modo', options: ['a', 'b'], default: 'a' },
    testo: { type: 'text', label: 'Testo', default: 'ciao' },
  };
  const values = { velocita: 0.5, colore: '#ff0000', acceso: true, modo: 'a', testo: 'ciao' };
  const root = mount(html`<${ParamsPanel} params=${params} values=${values} onChange=${(k, v) => changes.push([k, v])} />`);
  setValue(root.querySelector('#param-velocita'), '1.5', 'input');
  setValue(root.querySelector('#param-colore'), '#00ff00', 'input');
  setChecked(root.querySelector('#param-acceso'), false);
  setValue(root.querySelector('#param-modo'), 'b');
  setValue(root.querySelector('#param-testo'), 'nuovo');
  await settle();
  assert.deepEqual(changes, [['velocita', 1.5], ['colore', '#00ff00'], ['acceso', false], ['modo', 'b'], ['testo', 'nuovo']]);
});

test('parametri: scena senza parametri', () => {
  const root = mount(html`<${ParamsPanel} params=${{}} />`);
  assert.match(text(root), /non ha parametri/);
});

test('dati: valore, righe usate, catena, cursore e interruttori', async () => {
  const calls = [];
  const sim = fakeSim();
  const snapshot = {
    reads: [{ metric: 'temperature', line: 4 }],
    observations: [],
    chain: [{ metric: 'temperature', label: 'Temperatura', value: 20, norm: 0.55, line: 4, name: 'altezza', observed: 55, text: 'Temperatura 20 → norm 0.55 → riga 4 → altezza' }],
  };
  const root = mount(html`<${DataPanel} metrics=${METRICS} data=${sim.data} overrides=${{}} snapshot=${snapshot}
    onOverride=${(m, p) => calls.push(['override', m, p])} onClear=${(m) => calls.push(['clear', m])}
    onCopy=${(m) => calls.push(['copy', m])} />`);
  const s = text(root);
  assert.match(s, /Temperatura/);
  assert.match(s, /20/);
  assert.match(s, /PM10/);
  assert.match(s, /riga 4/);
  assert.match(s, /altezza/);
  assert.match(s, /Temperatura 20 → norm 0.55 → riga 4 → altezza/);
  const pm = root.querySelector('[data-metric="pm10"]');
  setChecked(pm.querySelector('input[aria-label="Dato mancante per PM10"]'), true);
  setChecked(pm.querySelector('input[aria-label="Dato vecchio per PM10"]'), true);
  setValue(pm.querySelector('input[aria-label="Valore di PM10"]'), '70', 'input');
  click(button(pm, 'copia nel codice'));
  await settle();
  assert.deepEqual(calls, [
    ['override', 'pm10', { missing: true }],
    ['override', 'pm10', { stale: true }],
    ['override', 'pm10', { value: 70 }],
    ['copy', 'pm10'],
  ]);
});

test('dati: dato mancante nasconde il valore e disabilita il cursore', () => {
  const sim = fakeSim();
  const root = mount(html`<${DataPanel} metrics=${METRICS} data=${sim.data} overrides=${{ pm10: { missing: true } }} />`);
  const pm = root.querySelector('[data-metric="pm10"]');
  assert.match(text(pm), /dato mancante/);
  assert.equal(pm.querySelector('input[aria-label="Valore di PM10"]').disabled, true);
});

test('tempo: pausa e velocità', async () => {
  const calls = [];
  const root = mount(html`<${TimePanel} now=${Date.parse('2026-10-27T14:32:00Z')} speed=${1} paused=${false}
    onSpeed=${(n) => calls.push(['speed', n])} onPause=${(b) => calls.push(['pause', b])} />`);
  assert.match(text(root), /\d{2}:\d{2}/);
  click(button(root, 'Pausa'));
  click(buttonLike(root, '×60'));
  await settle();
  assert.deepEqual(calls, [['pause', true], ['pause', false], ['speed', 60]]);
});

test('tela piatta: quattro facce e panorama con i ritagli', () => {
  const strip = mount(html`<${FlatPanel} space="strip" layout=${resolveLayout({})} />`);
  assert.deepEqual([...strip.querySelectorAll('.face span')].map((e) => e.textContent), ['Faccia 1', 'Faccia 2', 'Faccia 3', 'Faccia 4']);
  assert.equal(strip.querySelectorAll('.crop').length, 0);

  const wide = mount(html`<${FlatPanel} space="panorama" layout=${resolveLayout({ panoramaWidth: 2304 })} />`);
  assert.equal(wide.querySelectorAll('.face').length, 4);
  assert.equal(wide.querySelectorAll('.crop').length, 4);
  assert.match(text(wide), /come la vede l'opera/);
});

test('tela piatta: i ritagli sono tele vere, disegnate dall\'anteprima', async () => {
  let visto = null;
  let disdetta = 0;
  const preview = {
    subscribe(fn) { visto = fn; return () => { disdetta++; }; },
  };
  const wide = mount(html`<${FlatPanel} space="panorama" layout=${resolveLayout({})} preview=${preview} />`);
  await settle();
  const tele = [...wide.querySelectorAll('.crop canvas')];
  assert.equal(tele.length, 4, 'quattro tele, non quattro scatole vuote');
  assert.deepEqual(tele.map((c) => `${c.width}x${c.height}`), Array(4).fill('128x896'));
  assert.equal(typeof visto, 'function', 'la tela piatta si iscrive all\'anteprima');
  visto({ width: 512, height: 896 }); // non deve lanciare: in jsdom il contesto 2d non c'è
  unmount();
  await settle();
  assert.equal(disdetta, 1, 'uscendo si disiscrive');
});

test('editor: textarea di riserva, set, insert e notifica', async () => {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const changes = [];
  const ed = createEditor({ container, value: 'abc', onChange: (v) => changes.push(v) });
  const area = container.querySelector('textarea');
  assert.equal(area.value, 'abc');
  assert.equal(area.className, 'editor-fallback');
  ed.setValue('xyz');
  assert.equal(ed.getValue(), 'xyz');
  area.selectionStart = area.selectionEnd = 1;
  ed.insert('Q');
  await settle();
  assert.equal(ed.getValue(), 'xQyz');
  assert.deepEqual(changes, ['xQyz']);
  ed.focus();
  ed.refresh();
  ed.destroy();
  assert.equal(container.innerHTML, '');
});

test('dati: le variabili osservate mostrano solo l\'ultimo valore', () => {
  const sim = fakeSim();
  const snapshot = {
    reads: [],
    observations: [],
    chain: [
      { name: 'letto', line: 7, observed: 1, text: 'primo' },
      { name: 'letto', line: 7, observed: 2, text: 'secondo' },
      { name: 'altro', line: 8, observed: 3, text: 'terzo' },
    ],
  };
  const root = mount(html`<${DataPanel} metrics=${METRICS} data=${sim.data} snapshot=${snapshot} />`);
  const rows = [...root.querySelectorAll('.chain li')];
  assert.equal(rows.length, 2);
  assert.match(text(root), /secondo/);
  assert.ok(!text(root).includes('primo'));
});
