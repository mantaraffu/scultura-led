import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolveSchedule } from '../server/scheduler/schedule.js';
import { resolvePlaylist } from '../server/scheduler/playlist.js';
import { resolveSupervisorConfig } from '../server/supervisor/supervisor.js';

const read = (f) => JSON.parse(readFileSync(new URL(`../config/${f}`, import.meta.url), 'utf8'));

test('ogni grandezza ha unità e min < max', () => {
  for (const [name, def] of Object.entries(read('metrics.json'))) {
    assert.equal(typeof def.unit, 'string', name);
    assert.ok(def.min < def.max, name);
  }
});

test('la metricMap di widata punta solo a grandezze definite', () => {
  const metrics = read('metrics.json');
  const widata = read('sources.json').sources.find((s) => s.type === 'widata');
  for (const target of Object.values(widata.metricMap)) assert.ok(metrics[target], target);
});

test('schedule.json è valido: programma "Normale", l\'opera non si spegne mai', () => {
  const s = resolveSchedule(read('schedule.json'));
  assert.equal(s.timezone, 'Europe/Rome');
  assert.equal(s.default, 'Normale');
  assert.ok(Object.values(s.programs).flat().every((c) => c.blackout !== true));
});

test('playlist.json è valido', () => {
  assert.equal(resolvePlaylist(read('playlist.json')).defaultMinutes, 5);
});

test('supervisor.json acceso per il Mac mini, supervisor.dev.json spento, supervisor.soak.json acceso in finestra', () => {
  assert.equal(resolveSupervisorConfig(read('supervisor.json')).enabled, true);
  assert.equal(resolveSupervisorConfig(read('supervisor.dev.json')).enabled, false);
  const soak = resolveSupervisorConfig(read('supervisor.soak.json'));
  assert.deepEqual([soak.enabled, soak.kiosk, soak.debugPort, soak.reboot], [true, false, 9223, false]);
});

test('npm run dev:soak è npm run dev con supervisor.soak.json', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(scripts['dev:soak'], scripts.dev.replace('SCULTURA_SUPERVISOR=supervisor.dev.json', 'SCULTURA_SUPERVISOR=supervisor.soak.json'));
  assert.notEqual(scripts['dev:soak'], scripts.dev);
});
