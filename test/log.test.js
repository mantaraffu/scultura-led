import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLog, localDay } from '../server/log.js';

const tmp = () => mkdtempSync(join(tmpdir(), 'log-'));

test('una riga per evento nel file del giorno', () => {
  const dir = tmp();
  try {
    const t = Date.parse('2026-03-10T10:00:00Z');
    const log = createLog({ dir, now: () => t });
    log.info('avvio');
    log.warn('VX400', 'non risponde');
    log.error(new Error('rotto'));
    log.info({ a: 1 });
    const text = readFileSync(join(dir, `${localDay(t)}.log`), 'utf8');
    assert.deepEqual(text.trim().split('\n'), [
      '2026-03-10T10:00:00.000Z INFO avvio',
      '2026-03-10T10:00:00.000Z WARN VX400 non risponde',
      '2026-03-10T10:00:00.000Z ERROR rotto',
      '2026-03-10T10:00:00.000Z INFO {"a":1}',
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('gli a capo diventano " | " (una riga per evento)', () => {
  const dir = tmp();
  try {
    const log = createLog({ dir });
    log.error('Errore\n    at x\n    at y');
    assert.equal(log.events()[0].message, 'Errore |     at x |     at y');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('in memoria restano gli ultimi 100 eventi, come copia', () => {
  const dir = tmp();
  try {
    const log = createLog({ dir });
    for (let i = 0; i < 130; i++) log.info(`e${i}`);
    const events = log.events();
    assert.equal(events.length, 100);
    assert.equal(events[0].message, 'e30');
    assert.equal(events.at(-1).level, 'info');
    assert.equal(typeof events[0].at, 'string');
    events.length = 0;
    assert.equal(log.events().length, 100);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('al primo evento di un giorno cancella i file con più di 30 giorni, non gli altri', () => {
  const dir = tmp();
  try {
    writeFileSync(join(dir, '2026-01-01.log'), 'vecchio\n');
    writeFileSync(join(dir, '2026-02-20.log'), 'recente\n');
    writeFileSync(join(dir, 'launchd.log'), 'altro\n');
    let t = Date.parse('2026-03-10T12:00:00Z');
    const log = createLog({ dir, now: () => t });
    log.info('x');
    assert.deepEqual(readdirSync(dir).sort(), ['2026-02-20.log', '2026-03-10.log', 'launchd.log']);
    t = Date.parse('2026-03-25T12:00:00Z');
    log.info('y');
    assert.equal(existsSync(join(dir, '2026-02-20.log')), false);
    assert.equal(existsSync(join(dir, 'launchd.log')), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('un errore di scrittura non arriva al chiamante', () => {
  const dir = tmp();
  const log = createLog({ dir });
  rmSync(dir, { recursive: true, force: true });
  assert.doesNotThrow(() => log.warn('senza cartella'));
  assert.equal(log.events().at(-1).message, 'senza cartella');
});

test('echo ripete il messaggio; un echo incompleto o che lancia non dà fastidio', () => {
  const dir = tmp();
  try {
    const seen = [];
    const log = createLog({ dir, echo: { warn: (m) => seen.push(m), error: () => { throw new Error('no'); } } });
    log.warn('a');
    log.info('b');
    log.error('c');
    assert.deepEqual(seen, ['a']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cartella non creabile: nessun errore, gli eventi restano in memoria e nell\'eco', () => {
  const dir = tmp();
  try {
    const file = join(dir, 'file');
    writeFileSync(file, 'non sono una cartella');
    const seen = [];
    let log;
    assert.doesNotThrow(() => { log = createLog({ dir: join(file, 'logs'), echo: { info: (m) => seen.push(m) } }); });
    log.info('ancora vivo');
    assert.equal(log.events().at(-1).message, 'ancora vivo');
    assert.deepEqual(seen, ['ancora vivo']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
