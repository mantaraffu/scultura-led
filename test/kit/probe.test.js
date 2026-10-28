import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compileScene } from '../../kit/compile.js';
import { createProbe } from '../../kit/probe.js';

const metrics = {
  pm10: { label: 'PM10', unit: 'µg/m³', min: 0, max: 100 },
  humidity: { label: 'Umidità', unit: '%', min: 0, max: 100 },
};
const fake = {
  list: () => ['humidity', 'pm10'],
  get(metric) {
    if (metric === 'pm10') return { value: 30, norm: 0.3, stale: false, ageMinutes: 0, trend: null, history: [] };
    if (metric === 'humidity') return { value: 60, norm: 0.6, stale: false, ageMinutes: 0, trend: null, history: [] };
    return null;
  },
};
const scene = `
export default {
  draw(p, ctx, data) {
    const a = data.get('pm10');
    const b = data.get('humidity');
    const altezza = b.norm * 100;
    osserva('altezza', altezza);
    osserva('colore', p.color(1, 2, 3, 255));
    osserva('testo', 'ciao');
    osserva('acceso', true);
    return a;
  },
};
`;

test.before(() => { globalThis.__kitGuard = () => false; });
test.after(() => { delete globalThis.__kitGuard; delete globalThis.osserva; });

test('probe: registra letture, righe e tipi osservati', async () => {
  const probe = createProbe({ metrics, now: () => 123 });
  globalThis.osserva = (name, value) => probe.osservA(name, value);
  const mod = await compileScene(scene);
  mod.default.draw({ color: (...l) => ({ levels: l }) }, {}, probe.wrapData(fake));
  const snap = probe.snapshot();
  assert.equal(snap.reads.length, 2);
  assert.equal(snap.reads[0].metric, 'pm10');
  assert.equal(snap.reads[0].line, 4);
  assert.equal(snap.reads[1].line, 5);
  assert.equal(snap.observations.length, 4);
  assert.equal(snap.observations[0].value, 60);
  assert.equal(snap.observations[1].value, 'rgba(1, 2, 3, 255)');
  assert.equal(snap.observations[2].value, 'ciao');
  assert.equal(snap.observations[3].value, true);
  assert.equal(snap.observations[0].line, 7);
  assert.equal(snap.reads[0].at, 123);
});

test('probe: catena dalla grandezza letta più vicina sopra nella stessa funzione', async () => {
  const probe = createProbe({ metrics, now: () => 5 });
  globalThis.osserva = (name, value) => probe.osservA(name, value);
  const mod = await compileScene(scene);
  mod.default.draw({ color: () => ({ levels: [1, 2, 3, 255] }) }, {}, probe.wrapData(fake));
  const snap = probe.snapshot();
  const first = snap.chain[0];
  assert.equal(first.metric, 'humidity');
  assert.equal(first.label, 'Umidità');
  assert.equal(first.line, 5);
  assert.equal(first.name, 'altezza');
  assert.equal(first.observed, 60);
  assert.match(first.text, /Umidità 60 → norm 0\.6 → riga 5 → altezza/);
  assert.equal(snap.observations[0].source.metric, 'humidity');
});

test('probe: snapshot è una copia e reset azzera', async () => {
  const probe = createProbe({ metrics, now: () => 1 });
  const data = probe.wrapData(fake);
  data.get('pm10');
  const snap = probe.snapshot();
  snap.reads[0].value = 999;
  assert.equal(probe.snapshot().reads[0].value, 30);
  const v = probe.version;
  probe.reset();
  assert.deepEqual(probe.snapshot(), { reads: [], observations: [], chain: [] });
  assert.ok(probe.version > v);
});

test('probe: la riga si legge poche volte al secondo, non a ogni chiamata', () => {
  // Leggere la pila a ogni data.get()/osserva() costa: una scena che osserva dentro
  // un ciclo risulterebbe lenta nel kit pur girando bene sull'opera.
  let letture = 0;
  let orologio = 0;
  const probe = createProbe({
    metrics,
    now: () => orologio,
    lineBudget: 10,
    budgetWindowMs: 100,
    caller: () => { letture++; return { line: 7, column: 2, fn: 'draw' }; },
  });
  const data = probe.wrapData(fake);
  for (let i = 0; i < 500; i++) {
    probe.osservA('altezza', i);
    data.get('pm10');
  }
  assert.ok(letture <= 12, `pile lette ${letture} volte su 1000 chiamate`);
  const snap = probe.snapshot();
  assert.equal(snap.observations.at(-1).line, 7, 'la riga resta quella imparata');
  assert.equal(snap.reads.at(-1).line, 7);

  // Passata la finestra, si torna a guardare: se la scena cambia, la riga si aggiorna.
  orologio = 1000;
  probe.osservA('altezza', 1);
  assert.ok(letture > 10);
});

test('probe: il registro resta limitato e list passa oltre', () => {
  const probe = createProbe({ metrics, now: () => 1, max: 3 });
  const data = probe.wrapData(fake);
  assert.deepEqual(data.list(), ['humidity', 'pm10']);
  for (let i = 0; i < 5; i++) data.get('pm10');
  assert.equal(probe.snapshot().reads.length, 3);
});
