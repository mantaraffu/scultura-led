import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSimulator } from '../../server/sources/simulator.js';

const metrics = {
  pm10: { unit: 'µg/m³', min: 0, max: 100 },
  temperature: { unit: '°C', min: -5, max: 40 },
};

test('una lettura per grandezza e sensore, dentro i limiti', async () => {
  const sim = createSimulator({ metrics, sensors: ['A', 'B'], now: () => Date.parse('2026-10-23T12:00:00Z') });
  const out = await sim.poll();
  assert.equal(out.length, 4);
  for (const r of out) {
    assert.equal(r.source, 'simulator');
    assert.ok(r.value >= metrics[r.metric].min && r.value <= metrics[r.metric].max);
    assert.equal(r.ts, '2026-10-23T12:00:00.000Z');
  }
});

test('di giorno i valori sono più alti che di notte', async () => {
  const at = (iso) => createSimulator({ metrics, random: () => 0.5, now: () => Date.parse(iso) });
  const [day] = await at('2026-10-23T15:00:00Z').poll(); // 16:00 in Italia
  const [night] = await at('2026-10-23T03:00:00Z').poll(); // 04:00 in Italia
  assert.ok(day.value > night.value);
});
