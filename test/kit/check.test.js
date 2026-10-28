import { test } from 'node:test';
import assert from 'node:assert/strict';
import { staticChecks, verdict, usedMetrics } from '../../kit/check.js';

test('verdetto: una rottura durante la prova vale come errore', () => {
  const rotta = verdict({
    errors: [],
    warnings: [],
    fps: 60,
    runtime: [{ quando: 'senza il dato PM10', text: 'Il dato non c\'è (è null).', line: 14 }],
  });
  assert.equal(rotta.ready, false);
  assert.match(rotta.text, /Da correggere/);
  const problema = rotta.problems.find((p) => /senza il dato PM10/.test(p.text));
  assert.ok(problema, 'il problema dice in quale prova si è rotta');
  assert.equal(problema.line, 14);
  assert.match(problema.text, /Il dato non c'è/);

  const sana = verdict({ errors: [], warnings: [], fps: 60, runtime: [] });
  assert.equal(sana.ready, true);
});

const metrics = {
  pm10: { label: 'PM10', unit: 'µg/m³', min: 0, max: 100 },
  pm2_5: { label: 'PM2.5', unit: 'µg/m³', min: 0, max: 75 },
  temperature: { label: 'Temperatura', unit: '°C', min: -5, max: 40 },
};
const scene = {
  name: 'Prova',
  space: 'strip',
  metrics: ['temperature'],
  params: { velocita: { type: 'number', min: 0, max: 2, default: 1 } },
  draw() {},
};
const source = `export default {
  name: 'Prova',
  space: 'strip',
  metrics: ['temperature'],
  params: {
    velocita: { type: 'number', min: 0, max: 2, default: 1 },
  },
  draw(p, ctx, data) {
    return data.get('temperature');
  },
};`;

test('check: una scena valida non ha segnalazioni', () => {
  assert.deepEqual(staticChecks({ scene, source, metrics }), []);
});

test('check: nome, draw e space mancanti', () => {
  const checks = staticChecks({ scene: { space: 'piano' }, source: 'export default {\n  space: "piano",\n};', metrics });
  assert.ok(checks.some((c) => c.level === 'error' && /nome/.test(c.text) && c.line === 1));
  assert.ok(checks.some((c) => c.level === 'error' && /draw/.test(c.text)));
  assert.ok(checks.some((c) => c.level === 'warn' && /space/.test(c.text) && c.line === 2));
});

test('check: parametro senza default e parametro non valido', () => {
  const checks = staticChecks({
    scene: { ...scene, params: { velocita: { type: 'number', min: 0, max: 2 }, scelta: { type: 'choice', options: [] } } },
    source: 'export default {\n  params: {\n    velocita: { min: 0, max: 2 },\n  },\n};',
    metrics,
  });
  assert.ok(checks.some((c) => c.level === 'warn' && /velocita/.test(c.text) && /default/.test(c.text) && c.line === 3));
  assert.ok(checks.some((c) => c.level === 'warn' && /scelta/.test(c.text) && /non è valido/.test(c.text)));
});

test('check: grandezza sconosciuta in metrics e in data.get con suggerimento', () => {
  const checks = staticChecks({
    scene: { ...scene, metrics: ['pm25'] },
    source: "export default {\n  metrics: ['pm25'],\n  draw(p, ctx, data) {\n    return data.get('pm25');\n  },\n};",
    metrics,
  });
  const errors = checks.filter((c) => c.level === 'error');
  assert.equal(errors.length, 2);
  assert.ok(errors.every((c) => /pm25/.test(c.text) && /pm2_5/.test(c.text)));
  assert.deepEqual(errors.map((c) => c.line).sort(), [2, 4]);
});

test('check: frameCount, millis e createCanvas con la riga', () => {
  const checks = staticChecks({
    scene,
    source: `export default {
  draw(p) {
    const t = frameCount + millis();
    p.createCanvas(10, 10);
    return t;
  },
};`,
    metrics,
  });
  assert.ok(checks.some((c) => c.level === 'warn' && /frameCount/.test(c.text) && c.line === 3));
  assert.ok(checks.some((c) => c.level === 'warn' && /millis/.test(c.text) && c.line === 3));
  assert.ok(checks.some((c) => c.level === 'warn' && /createCanvas/.test(c.text) && c.line === 4));
});

test('check: usedMetrics toglie doppioni e valori non validi', () => {
  assert.deepEqual(usedMetrics({ metrics: ['pm10', 'pm10', '', 3] }), ['pm10']);
  assert.deepEqual(usedMetrics({ metrics: 'pm10' }), []);
});

test('check: verdetto', () => {
  const ok = verdict({ errors: [], fps: 60, warnings: [] });
  assert.equal(ok.ready, true);
  assert.match(ok.text, /Pronta/);
  const slow = verdict({ errors: [], fps: 20, warnings: [] });
  assert.equal(slow.ready, false);
  assert.match(slow.text, /20 fps/);
  assert.equal(slow.problems.length, 1);
  const warn = verdict({ errors: [], fps: 60, warnings: [{ level: 'warn', text: 'x', line: 2 }] });
  assert.equal(warn.ready, false);
  assert.match(warn.text, /1 avviso/);
  const bad = verdict({ errors: [{ level: 'error', text: 'e', line: 1 }], fps: 60, warnings: [] });
  assert.equal(bad.ready, false);
  assert.match(bad.text, /1 errore/);
});
