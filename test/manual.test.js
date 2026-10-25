import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createManualState } from '../server/manual.js';

const T0 = Date.parse('2026-10-25T18:00:00Z');
const HOUR = 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString();

function setup() {
  const dir = mkdtempSync(join(tmpdir(), 'manual-'));
  const file = join(dir, 'manual.json');
  const t = { v: T0 };
  const warnings = [];
  const log = { warn: (m) => warnings.push(m) };
  const make = () => createManualState({ file, now: () => t.v, log });
  return { dir, file, t, warnings, make, done: () => rmSync(dir, { recursive: true, force: true }) };
}

test('opera spenta: resta finché non si riaccende, anche dopo un riavvio', () => {
  const s = setup();
  try {
    const m = s.make();
    assert.deepEqual(m.get(), { off: null, brightness: null });
    m.setOff(true);
    assert.deepEqual(m.get().off, { since: iso(T0) });
    s.t.v += 1000;
    m.setOff(true); // già spenta: l'ora resta quella della prima volta
    assert.deepEqual(m.get().off, { since: iso(T0) });
    const again = s.make();
    assert.deepEqual(again.get().off, { since: iso(T0) });
    again.setOff(false);
    assert.equal(again.get().off, null);
    assert.equal(s.make().get().off, null);
  } finally {
    s.done();
  }
});

test('luminosità a mano: valida fino a until, poi expire la cancella anche dal file', () => {
  const s = setup();
  try {
    const m = s.make();
    m.setBrightness(0.6, T0, T0 + HOUR);
    assert.deepEqual(m.get().brightness, { value: 0.6, since: iso(T0), until: iso(T0 + HOUR) });
    assert.equal(m.expire(), false);
    s.t.v = T0 + HOUR;
    assert.equal(m.get().brightness, null);
    assert.equal(m.expire(), true);
    assert.equal(m.expire(), false);
    assert.equal(JSON.parse(readFileSync(s.file, 'utf8')).brightness, null);
  } finally {
    s.done();
  }
});

test('luminosità senza scadenza (until null) e clearBrightness', () => {
  const s = setup();
  try {
    const m = s.make();
    m.setBrightness(0.3, T0, null);
    s.t.v = T0 + 100 * HOUR;
    assert.equal(m.get().brightness.value, 0.3);
    assert.equal(s.make().get().brightness.until, null);
    m.clearBrightness();
    assert.equal(m.get().brightness, null);
    assert.equal(s.make().get().brightness, null);
  } finally {
    s.done();
  }
});

test('file illeggibile o con valori sbagliati: si riparte senza stato manuale', () => {
  const s = setup();
  try {
    writeFileSync(s.file, '{rotto');
    assert.deepEqual(s.make().get(), { off: null, brightness: null });
    assert.match(s.warnings.join(), /illeggibile/);
    writeFileSync(s.file, JSON.stringify({ off: { since: 3 }, brightness: { value: 7, since: 'x', until: null } }));
    assert.deepEqual(s.make().get(), { off: null, brightness: null });
  } finally {
    s.done();
  }
});

test('setUntil: nuova scadenza, valore e since restano; senza luminosità a mano non fa nulla', () => {
  const s = setup();
  try {
    const m = s.make();
    m.setUntil(T0 + HOUR);
    assert.equal(m.get().brightness, null);
    m.setBrightness(0.6, T0, T0 + HOUR);
    s.t.v = T0 + 10;
    m.setUntil(T0 + 3 * HOUR);
    assert.deepEqual(m.get().brightness, { value: 0.6, since: iso(T0), until: iso(T0 + 3 * HOUR) });
    assert.deepEqual(s.make().get().brightness, { value: 0.6, since: iso(T0), until: iso(T0 + 3 * HOUR) });
    m.setUntil(null);
    assert.equal(m.get().brightness.until, null);
  } finally {
    s.done();
  }
});
