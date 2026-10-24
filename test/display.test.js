import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDisplay } from '../server/display.js';

function fakeVx400(connected) {
  const calls = [];
  return {
    calls,
    connected,
    status() { return { connected: this.connected }; },
    async setBrightness(v) { calls.push(['brightness', v]); return this.connected; },
    async setMode(m) { calls.push(['mode', m]); return this.connected; },
  };
}

const commandsOf = (sent) => sent.map((m) => [m.command, m.value]);

test('senza VX400 il renderer fa luminosità e blackout', async () => {
  const sent = [];
  const display = createDisplay({ broadcast: (m) => sent.push(m) });
  assert.deepEqual(display.soft(), { softBrightness: 1, softBlackout: false });
  await display.set({ brightness: 0.4 });
  await display.set({ blackout: true });
  assert.deepEqual(display.soft(), { softBrightness: 0.4, softBlackout: true });
  assert.deepEqual(display.desired(), { brightness: 0.4, blackout: true });
  assert.ok(sent.every((m) => m.type === 'command'));
  assert.deepEqual(commandsOf(sent), [
    ['softBrightness', 0.4], ['softBlackout', false],
    ['softBrightness', 0.4], ['softBlackout', true],
  ]);
});

test('con VX400 connesso comanda il controller e il renderer resta pieno', async () => {
  const sent = [];
  const vx = fakeVx400(true);
  const display = createDisplay({ vx400: vx, broadcast: (m) => sent.push(m) });
  await display.set({ brightness: 0.3, blackout: true });
  assert.deepEqual(vx.calls, [['brightness', 0.3], ['mode', 'blackout']]);
  assert.deepEqual(display.soft(), { softBrightness: 1, softBlackout: true }); // il nero passa sempre al renderer
  await display.set({ blackout: false });
  assert.deepEqual(display.soft(), { softBrightness: 1, softBlackout: false });
  assert.deepEqual(vx.calls.at(-1), ['mode', 'normal']);
});

test('VX400 che cade e torna: il ripiego passa al renderer e poi torna al controller', async () => {
  const sent = [];
  const vx = fakeVx400(true);
  const display = createDisplay({ vx400: vx, broadcast: (m) => sent.push(m) });
  await display.set({ brightness: 0.25 });
  sent.length = 0;
  vx.connected = false;
  display.vx400Changed();
  assert.deepEqual(commandsOf(sent), [['softBrightness', 0.25], ['softBlackout', false]]);
  display.vx400Changed(); // nessun cambiamento: niente messaggi
  assert.equal(sent.length, 2);
  vx.connected = true;
  display.vx400Changed();
  assert.deepEqual(commandsOf(sent).slice(2), [['softBrightness', 1], ['softBlackout', false]]);
});

test('valori non validi rifiutati, luminosità limitata a 0–1', async () => {
  const display = createDisplay({ broadcast: () => {} });
  await assert.rejects(display.set({ brightness: 'tanta' }), RangeError);
  await assert.rejects(display.set({ blackout: 'sì' }), RangeError);
  await display.set({ brightness: 3 });
  assert.equal(display.desired().brightness, 1);
});

test('VX400 che rifiuta un comando: applied false, il driver cade e il ripiego passa al renderer', async () => {
  const sent = [];
  const vx = fakeVx400(true);
  vx.setMode = async () => { vx.connected = false; display.vx400Changed(); return false; }; // come il driver reale
  const display = createDisplay({ vx400: vx, broadcast: (m) => sent.push(m) });
  assert.deepEqual(await display.set({ brightness: 0.5, blackout: true }), { applied: false });
  assert.deepEqual(display.soft(), { softBrightness: 0.5, softBlackout: true });
  vx.connected = true;
  display.vx400Changed();
  assert.deepEqual(display.soft(), { softBrightness: 1, softBlackout: true });
});

test('applied è true solo se ogni chiamata al driver ha restituito true', async () => {
  const vx = fakeVx400(true);
  const display = createDisplay({ vx400: vx, broadcast: () => {} });
  assert.deepEqual(await display.set({ brightness: 0.5 }), { applied: true });
  vx.setBrightness = async () => false;
  assert.deepEqual(await display.set({ brightness: 0.4, blackout: false }), { applied: false });
  assert.deepEqual(await createDisplay({ broadcast: () => {} }).set({ blackout: true }), { applied: true });
});

test('set manda sempre lo stato soft, senza dedup', async () => {
  const sent = [];
  const display = createDisplay({ broadcast: (m) => sent.push(m) });
  await display.set({ blackout: false });
  await display.set({ blackout: false });
  assert.equal(sent.length, 4);
});

test('chiave presente ma senza valore rifiutata', async () => {
  const display = createDisplay({ broadcast: () => {} });
  await assert.rejects(display.set({ blackout: undefined }), RangeError);
});
