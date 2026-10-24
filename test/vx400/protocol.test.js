import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checksum, commands, levelOf, encode, encodeResponse, createParser } from '../../server/vx400/protocol.js';

const hex = (buf) => [...buf].map((b) => b.toString(16).padStart(2, '0')).join(' ');
const bytes = (s) => Buffer.from(s.split(' ').map((h) => parseInt(h, 16)));

test('ping e modalità: frame completi (normal/freeze/blackout uguali al modulo Companion)', () => {
  assert.equal(hex(encode(commands.ping(), 0)), '55 aa 00 00 fe 00 00 00 00 00 00 00 02 00 00 00 02 00 57 56');
  assert.equal(hex(encode(commands.display('normal'), 0)), '55 aa 00 00 fe 00 00 00 00 00 01 00 04 00 00 13 02 00 03 00 70 56');
  assert.equal(hex(encode(commands.display('freeze'), 0)), '55 aa 00 00 fe 00 00 00 00 00 01 00 04 00 00 13 02 00 04 00 71 56');
  assert.equal(hex(encode(commands.display('blackout'), 0)), '55 aa 00 00 fe 00 00 00 00 00 01 00 04 00 00 13 02 00 05 00 72 56');
  assert.equal(hex(encode(commands.testPattern(2), 0)), '55 aa 00 00 fe 00 00 00 00 00 01 00 04 00 00 13 02 00 06 02 75 56');
  assert.equal(hex(encode(commands.inputStatus(), 0)), '55 aa 00 00 fe 00 00 00 00 00 00 00 01 00 01 13 00 01 69 56');
});

test('il numero di serie entra nel frame e nel checksum', () => {
  assert.equal(hex(encode(commands.ping(), 7)), '55 aa 00 07 fe 00 00 00 00 00 00 00 02 00 00 00 02 00 5e 56');
  assert.equal(encode(commands.ping(), 256 + 7)[3], 7);
});

test('luminosità da 0 a 100% a passi del 10%', () => {
  const expected = [
    [0, '00 55 5a'], [10, '1a 6f 5a'], [20, '33 88 5a'], [30, '4d a2 5a'], [40, '66 bb 5a'], [50, '80 d5 5a'],
    [60, '99 ee 5a'], [70, 'b3 08 5b'], [80, 'cc 21 5b'], [90, 'e6 3b 5b'], [100, 'ff 54 5b'],
  ];
  for (const [percent, tail] of expected) {
    const frame = hex(encode(commands.brightness(levelOf(percent / 100)), 0));
    assert.equal(frame, `55 aa 00 00 fe ff 01 ff ff ff 01 00 01 00 00 02 01 00 ${tail}`, `${percent}%`);
  }
});

test('preset da 1 a 10 (n da 0 a 9)', () => {
  const tails = ['00 ba 56', '01 bb 56', '02 bc 56', '03 bd 56', '04 be 56', '05 bf 56', '06 c0 56', '07 c1 56', '08 c2 56', '09 c3 56'];
  tails.forEach((tail, n) => {
    assert.equal(hex(encode(commands.preset(n), 0)), `55 aa 00 00 fe 00 00 00 00 00 01 00 00 01 51 13 01 00 ${tail}`);
  });
});

test('valori fuori intervallo rifiutati; levelOf limita a 0–1', () => {
  assert.throws(() => commands.brightness(256), RangeError);
  assert.throws(() => commands.brightness(1.5), RangeError);
  assert.throws(() => commands.display('spento'), RangeError);
  assert.throws(() => commands.testPattern(-1), RangeError);
  assert.throws(() => commands.preset(10), RangeError);
  assert.deepEqual([levelOf(-1), levelOf(0.5), levelOf(2)], [0, 128, 255]);
  assert.deepEqual(checksum([0xfe]), [0x53, 0x56]);
});

test('parser: risposta a una lettura con i dati, anche spezzata in più pezzi', () => {
  const frame = bytes('aa 55 00 05 fe 00 00 00 00 00 00 00 02 00 00 00 02 00 11 62 cf 56');
  const push = createParser();
  assert.deepEqual(push(frame.subarray(0, 7)), []);
  const [r] = push(frame.subarray(7));
  assert.equal(r.ack, 0);
  assert.equal(r.serial, 5);
  assert.equal(r.code, 0);
  assert.equal(r.register, 2);
  assert.equal(r.length, 2);
  assert.deepEqual([...r.data], [0x11, 0x62]);
});

test('parser: salta i byte spuri e i frame con checksum sbagliato', () => {
  const good = encodeResponse(encode(commands.ping(), 9).subarray(2, 16), { data: [0x11, 0x62] });
  const bad = Buffer.from(good);
  bad[bad.length - 1] ^= 0xff;
  const frames = createParser()(Buffer.concat([bytes('00 aa 13'), bad, good]));
  assert.equal(frames.length, 1);
  assert.equal(frames[0].serial, 9);
});

test('parser: risposta a una scrittura con o senza i dati', () => {
  const header = encode(commands.brightness(128), 3).subarray(2, 16);
  const withData = encodeResponse(header, { data: [128] });
  // Risposta senza dati ma con la lunghezza della richiesta (1): il documento non esclude questo caso.
  const body = [...header];
  body[0] = 0;
  body.push(1, 0);
  const withoutData = Buffer.from([0xaa, 0x55, ...body, ...checksum(body)]);
  const push = createParser();
  assert.deepEqual(push(withData).map((f) => [f.serial, f.data.length]), [[3, 1]]);
  assert.deepEqual(push(withoutData).map((f) => [f.serial, f.data.length]), [[3, 0]]);
});

test('parser: risposta di lettura con errore e senza dati; due risposte nello stesso pezzo', () => {
  const body = [1, 4, 0xfe, 0, 0, 0, 0, 0, 0, 0, 2, 0, 0, 0, 2, 0]; // ack 1, lunghezza 2, nessun dato
  const errored = Buffer.from([0xaa, 0x55, ...body, ...checksum(body)]);
  const [r] = createParser()(errored);
  assert.equal(r.ack, 1);
  assert.equal(r.length, 2);
  assert.equal(r.data.length, 0);
  const full = bytes('aa 55 00 05 fe 00 00 00 00 00 00 00 02 00 00 00 02 00 11 62 cf 56');
  const frames = createParser()(Buffer.concat([full, errored]));
  assert.deepEqual(frames.map((f) => [f.ack, f.data.length]), [[0, 2], [1, 0]]);
});

test('parser delle richieste: le letture non hanno dati, le scritture sì', () => {
  const push = createParser({ requests: true });
  const frames = push(Buffer.concat([encode(commands.ping(), 1), encode(commands.brightness(77), 2)]));
  assert.deepEqual(frames.map((f) => [f.serial, f.code, f.register, f.length, [...f.data]]), [
    [1, 0, 2, 2, []],
    [2, 1, 0x02000001, 1, [77]],
  ]);
  assert.equal(frames[0].header.length, 14);
});

test('encodeResponse: ack e dati', () => {
  const header = encode(commands.ping(), 4).subarray(2, 16);
  assert.equal(hex(encodeResponse(header, { ack: 2 })), 'aa 55 02 04 fe 00 00 00 00 00 00 00 02 00 00 00 00 00 5b 56');
});
