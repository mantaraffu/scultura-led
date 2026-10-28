import './dom.js';
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { mount, unmount, html, settle, click, setValue, button, buttonLike, text } from './dom.js';
import { App } from '../../kit/app.js';
import { METRICS, SCENE_SOURCE, fakeSim, fakeStage, fakeStorage } from './fixtures.js';

afterEach(unmount);

function start(overrides = {}) {
  const stage = fakeStage();
  const sim = fakeSim();
  const storage = overrides.storage ?? fakeStorage();
  const simFactory = () => sim;
  const stageFactory = () => stage;
  const root = mount(html`<${App} metrics=${METRICS} initialSource=${overrides.source ?? SCENE_SOURCE}
    simFactory=${simFactory} stageFactory=${stageFactory} storage=${storage}
    scenes=${overrides.scenes ?? []} fetchScene=${overrides.fetchScene}
    delayMs=${0} tickMs=${100000} autoSaveMs=${100000} checkMs=${0} checkStepMs=${0} />`);
  return { root, stage, sim, storage };
}

test('app: editor, compilazione e avvio della scena', async () => {
  const { root, stage } = start();
  await settle();
  assert.equal(root.querySelector('textarea').value, SCENE_SOURCE);
  assert.match(text(root), /Controlla la scena/);
  assert.ok(root.querySelector('#param-velocita'), 'parametri della scena');
  assert.equal(stage.calls.filter((c) => c[0] === 'run').length, 1);
  const run = stage.calls.find((c) => c[0] === 'run');
  assert.equal(run[1].default.name, 'La mia scena');
  assert.equal(run[2].source, SCENE_SOURCE);
});

test('app: una modifica ricompila, un errore ferma e si vede in italiano', async () => {
  const { root, stage } = start();
  await settle();
  const area = root.querySelector('textarea');
  setValue(area, SCENE_SOURCE.replace("name: 'La mia scena'", "name: 'Altra scena'"), 'input');
  await settle();
  assert.equal(stage.calls.filter((c) => c[0] === 'run').length, 2);

  setValue(area, 'export default {', 'input');
  await settle();
  assert.match(text(root), /simbolo|Manca una parentesi/);
  assert.ok(stage.calls.some((c) => c[0] === 'stop'));
  assert.equal(root.querySelector('.alert.danger') !== null, true);
});

test('app: scheda Dati e copia del data.get nel codice', async () => {
  const { root } = start();
  await settle();
  click(button(root, 'Dati'));
  await settle();
  const row = root.querySelector('[data-metric="temperature"]');
  assert.ok(row);
  click([...row.querySelectorAll('button')].find((b) => b.textContent === 'copia nel codice'));
  await settle();
  assert.match(root.querySelector('textarea').value, /const temperature = data\.get\('temperature'\)/);
});

test('app: ripristino del lavoro salvato', async () => {
  const saved = SCENE_SOURCE.replace("name: 'La mia scena'", "name: 'Salvata'");
  const { root } = start({ storage: fakeStorage({ 'scultura-kit-scena': saved }) });
  await settle();
  assert.match(text(root), /lavoro salvato/);
  click(button(root, 'Ripristina'));
  await settle();
  assert.equal(root.querySelector('textarea').value, saved);
  assert.doesNotMatch(text(root), /lavoro salvato/);
});

test('app: le scene dell\'opera si aprono dall\'elenco', async () => {
  const codice = "export default {\n  name: 'Gravità',\n  space: 'strip',\n  metrics: ['people'],\n  draw(p, ctx, data) { p.background(0); },\n};\n";
  const chiesti = [];
  const scenes = [
    { file: 'gravita.js', name: 'Gravità', author: 'scultura-led', space: 'strip', metrics: ['people', 'pm10'] },
    { file: 'correnti.js', name: 'Correnti', author: 'scultura-led', space: 'panorama', metrics: ['wind_dir'] },
  ];
  const { root } = start({
    scenes,
    fetchScene: async (file) => { chiesti.push(file); return codice; },
  });
  await settle();

  click(button(root, 'Scene dell\'opera'));
  await settle();
  const schermo = text(root);
  assert.match(schermo, /Gravità/);
  assert.match(schermo, /Correnti/);
  assert.match(schermo, /tutto il giro|panorama/i, 'dice anche com\'è fatta');

  click(buttonLike(root, 'Gravità'));
  await settle();
  assert.deepEqual(chiesti, ['gravita.js']);
  assert.equal(root.querySelector('textarea').value, codice);
  assert.doesNotMatch(text(root), /Correnti/, 'scelta una, l\'elenco si chiude');
});

test('app: senza scene pubblicate il pulsante non c\'è', async () => {
  const { root } = start({ scenes: [] });
  await settle();
  assert.equal(button(root, 'Scene dell\'opera'), null);
});

test('app: nuova scena dal modello', async () => {
  const { root } = start();
  await settle();
  click(button(root, 'Nuova scena'));
  await settle();
  assert.match(root.querySelector('textarea').value, /La mia scena/);
  assert.match(root.querySelector('textarea').value, /osserva\('altezza'/);
  assert.match(text(root), /Nuova scena dal modello/);
});

test('app: controlla la scena pronta, e dice come inviarla', async () => {
  const { root, sim } = start();
  await settle();
  click(button(root, 'Controlla la scena'));
  await settle();
  assert.match(text(root), /Pronta da inviare/);
  assert.match(text(root), /Salva.*file|file.*autore/i, 'spiega come inviare il file all\'autore');
  assert.deepEqual(sim.overrides(), {});
});

test('app: la scena che si rompe col dato mancante non è pronta', async () => {
  const { root, sim, stage } = start();
  await settle();
  // la scena si rompe quando il dato sparisce: è il caso che il controllo deve prendere
  const vero = sim.setOverride.bind(sim);
  sim.setOverride = (metric, patch) => {
    vero(metric, patch);
    if (patch?.missing === true) stage.fail({ text: 'Il dato non c\'è (è null): controlla con if (dato) prima di usarlo.', line: 14 });
  };
  click(button(root, 'Controlla la scena'));
  await settle();
  const schermo = text(root);
  assert.doesNotMatch(schermo, /Pronta da inviare/);
  assert.match(schermo, /Da correggere/);
  assert.match(schermo, /senza il dato|dato mancante/i, 'dice in quale prova si è rotta');
  assert.match(schermo, /riga 14/);
  assert.ok(stage.calls.filter((c) => c[0] === 'run').length >= 2, 'la scena riparte dopo la rottura');
  assert.deepEqual(sim.overrides(), {}, 'i ritocchi della prova vengono tolti');
});
