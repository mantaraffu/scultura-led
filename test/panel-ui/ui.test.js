import { mount, html, settle, click, setValue, setChecked, button, text } from './dom.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { useDraft, SaveBar, ConfirmButton, Toggle, ParamControl, Card, Rows } from '../../panel/ui.js';

test('useDraft e SaveBar: la barra compare solo con modifiche; Annulla torna al valore del server', async () => {
  const saved = [];
  function Editor({ server }) {
    const d = useDraft(server);
    return html`<div><span id="v">${d.value.n}</span><button onClick=${() => d.set({ n: d.value.n + 1 })}>più</button>
      <${SaveBar} dirty=${d.dirty} busy=${false} onSave=${() => saved.push(d.value)} onCancel=${d.reset} /></div>`;
  }
  const root = mount(html`<${Editor} server=${{ n: 1 }} />`);
  assert.equal(button(root, 'Salva'), null);
  click(button(root, 'più'));
  await settle();
  assert.equal(root.querySelector('#v').textContent, '2');
  click(button(root, 'Salva'));
  assert.deepEqual(saved, [{ n: 2 }]);
  click(button(root, 'Annulla'));
  await settle();
  assert.equal(root.querySelector('#v').textContent, '1');
  assert.equal(button(root, 'Salva'), null);
});

test('ConfirmButton: chiede conferma; "No" annulla, "Sì" conferma', async () => {
  let done = 0;
  const root = mount(html`<${ConfirmButton} label="Spegni l'opera" question="Spegnere?" className="danger" onConfirm=${() => done++} />`);
  click(button(root, "Spegni l'opera"));
  await settle();
  assert.match(text(root), /Spegnere\?/);
  click(button(root, 'No'));
  await settle();
  assert.equal(done, 0);
  click(button(root, "Spegni l'opera"));
  await settle();
  click(button(root, "Sì, spegni l'opera"));
  await settle();
  assert.equal(done, 1);
  assert.ok(button(root, "Spegni l'opera"));
});

test('Toggle e controlli dei parametri per ogni tipo', async () => {
  const got = [];
  const on = (name) => (v) => got.push([name, v]);
  const root = mount(html`<div>
    <${Toggle} checked=${true} label="attiva" onChange=${on('toggle')} />
    <${ParamControl} name="speed" def=${{ type: 'number', label: 'Velocità', min: 0, max: 2, step: 0.1, unit: '×', default: 1 }} value=${1} onChange=${on('speed')} />
    <${ParamControl} name="n" def=${{ type: 'number', label: 'Numero', min: null, max: null, step: null, unit: null, default: 3 }} value=${3} onChange=${on('n')} />
    <${ParamControl} name="tint" def=${{ type: 'color', label: 'Colore', default: '#ff7800' }} value="#ff7800" onChange=${on('tint')} />
    <${ParamControl} name="rain" def=${{ type: 'boolean', label: 'Pioggia', default: false }} value=${false} onChange=${on('rain')} />
    <${ParamControl} name="mode" def=${{ type: 'choice', label: 'Modo', options: ['onde', 'punti'], default: 'onde' }} value="onde" onChange=${on('mode')} />
    <${ParamControl} name="word" def=${{ type: 'text', label: 'Parola', default: 'ciao' }} value="ciao" onChange=${on('word')} />
  </div>`);
  assert.match(text(root), /Velocità/);
  assert.match(text(root), /1 ×/);
  setChecked(root.querySelector('input[role="switch"]'), false);
  setValue(root.querySelector('#param-speed'), '1.5', 'input');
  setValue(root.querySelector('#param-n'), '7');
  setValue(root.querySelector('#param-tint'), '#00ff00', 'input');
  setChecked(root.querySelectorAll('input[role="switch"]')[1], true);
  setValue(root.querySelector('#param-mode'), 'punti');
  setValue(root.querySelector('#param-word'), 'mare');
  await settle();
  assert.deepEqual(got, [['toggle', false], ['speed', 1.5], ['n', 7], ['tint', '#00ff00'], ['rain', true], ['mode', 'punti'], ['word', 'mare']]);
  assert.equal(root.querySelector('#param-speed').type, 'range');
  assert.equal(root.querySelector('#param-n').type, 'number');
});

test('Card e Rows', () => {
  const root = mount(html`<${Card} title="Opera"><${Rows} rows=${[['Scena', 'Barre'], ['Segnale', 'adesso']]} /></${Card}>`);
  assert.equal(root.querySelector('h2').textContent, 'Opera');
  assert.deepEqual([...root.querySelectorAll('dt')].map((e) => e.textContent), ['Scena', 'Segnale']);
  assert.deepEqual([...root.querySelectorAll('dd')].map((e) => e.textContent), ['Barre', 'adesso']);
});

test('cursore senza passo dichiarato: passo tondo; intervallo nullo: passo libero', () => {
  const root = mount(html`<div>
    <${ParamControl} name="speed" def=${{ type: 'number', label: 'Velocità', min: 0.1, max: 3, step: null, unit: null, default: 1 }} value=${1} onChange=${() => {}} />
    <${ParamControl} name="big" def=${{ type: 'number', label: 'Grande', min: 0, max: 5000, unit: null, default: 1 }} value=${1} onChange=${() => {}} />
    <${ParamControl} name="flat" def=${{ type: 'number', label: 'Fermo', min: 2, max: 2, step: null, unit: null, default: 2 }} value=${2} onChange=${() => {}} />
  </div>`);
  assert.equal(root.querySelector('#param-speed').getAttribute('step'), '0.01');
  assert.equal(root.querySelector('#param-big').getAttribute('step'), '10');
  assert.equal(root.querySelector('#param-flat').getAttribute('step'), 'any');
});
