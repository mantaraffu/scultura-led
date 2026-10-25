import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  hashPassword, verifyPassword, readAdmin, writeAdmin, createSessions, createLimiter, MIN_PASSWORD,
} from '../../server/panel/auth.js';

const DAY = 24 * 3600 * 1000;

test('password: scrypt, verifica giusta e sbagliata, formati rotti, minimo 10 caratteri', async () => {
  const hash = await hashPassword('una-password-lunga');
  assert.match(hash, /^scrypt\$\d+\$\d+\$\d+\$[^$]+\$[^$]+$/);
  assert.notEqual(hash, await hashPassword('una-password-lunga')); // sale diverso
  assert.equal(await verifyPassword('una-password-lunga', hash), true);
  assert.equal(await verifyPassword('un-altra-password', hash), false);
  assert.equal(await verifyPassword('una-password-lunga', 'rotto'), false);
  assert.equal(await verifyPassword(undefined, hash), false);
  await assert.rejects(hashPassword('corta'), new RegExp(`almeno ${MIN_PASSWORD}`));
});

test('admin.json: scritto con permessi 0600, letto; assente o rotto → null', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'auth-'));
  try {
    const file = join(dir, 'admin.json');
    assert.equal(readAdmin(file), null);
    await writeAdmin(file, 'password-di-prova', Date.parse('2026-10-25T10:00:00Z'));
    const admin = readAdmin(file);
    assert.equal(admin.updatedAt, '2026-10-25T10:00:00.000Z');
    assert.equal(await verifyPassword('password-di-prova', admin.hash), true);
    assert.equal(statSync(file).mode & 0o777, 0o600);
    assert.doesNotMatch(readFileSync(file, 'utf8'), /password-di-prova/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sessioni: create, check con rinnovo, scadenza, destroy; nel file solo le impronte', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sess-'));
  try {
    const file = join(dir, 'sessions.json');
    let t = 0;
    const s = createSessions({ file, now: () => t });
    const token = s.create();
    assert.match(token, /^[A-Za-z0-9_-]{43}$/);
    const key = s.check(token);
    assert.match(key, /^[0-9a-f]{64}$/);
    assert.doesNotMatch(readFileSync(file, 'utf8'), new RegExp(token));
    assert.equal(s.check('inventato-inventato-inventato'), null);
    t = 29 * DAY;
    assert.equal(s.check(token), key); // rinnovata: altri 30 giorni da adesso
    t = 58 * DAY;
    assert.equal(createSessions({ file, now: () => t }).check(token), key); // sopravvive al riavvio
    t = 89 * DAY;
    assert.equal(s.check(token), null); // scaduta
    const other = s.create();
    s.destroy(other);
    assert.equal(s.check(other), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('destroyAllExcept: resta solo la sessione indicata', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sess-'));
  try {
    const s = createSessions({ file: join(dir, 'sessions.json'), now: () => 0 });
    const a = s.create();
    const b = s.create();
    s.destroyAllExcept(s.check(a));
    assert.ok(s.check(a));
    assert.equal(s.check(b), null);
    s.destroyAllExcept(null);
    assert.equal(s.check(a), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('limiter: al quinto errore blocca per 5 minuti, poi si riprova; un successo azzera', () => {
  let t = 0;
  const l = createLimiter({ now: () => t });
  for (let i = 0; i < 4; i++) assert.equal(l.fail(), false);
  l.success();
  for (let i = 0; i < 4; i++) assert.equal(l.fail(), false);
  assert.equal(l.lockedUntil(), null);
  assert.equal(l.fail(), true);
  assert.equal(l.lockedUntil(), 5 * 60 * 1000);
  t = 5 * 60 * 1000;
  assert.equal(l.lockedUntil(), null);
});

test('verifyPassword: parametri scrypt fuori misura o campi vuoti → false, senza lanciare', async () => {
  const good = (await hashPassword('una-password-lunga')).split('$');
  const make = (i, v) => good.map((x, j) => (j === i ? v : x)).join('$');
  for (const bad of [make(1, String(2 ** 21)), make(1, '1000'), make(2, '0'), make(3, '100'), make(4, ''), make(5, '')]) {
    assert.equal(await verifyPassword('una-password-lunga', bad), false, bad);
  }
});

test('password: NFC e NFD della stessa parola sono la stessa password', async () => {
  const hash = await hashPassword('caffè-lungo-1'.normalize('NFD'));
  assert.equal(await verifyPassword('caffè-lungo-1'.normalize('NFC'), hash), true);
});

test('sessions.json ha permessi 0600; destroyAllExcept("constructor") non lascia sessioni', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sess-'));
  try {
    const file = join(dir, 'sessions.json');
    const s = createSessions({ file, now: () => 0 });
    const a = s.create();
    assert.equal(statSync(file).mode & 0o777, 0o600);
    s.destroyAllExcept('constructor');
    assert.equal(s.check(a), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('valid(key): sessione esistente e non scaduta, senza rinnovarla', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sess-'));
  try {
    const file = join(dir, 'sessions.json');
    let t = 0;
    const s = createSessions({ file, now: () => t });
    const token = s.create();
    const key = s.check(token);
    const before = readFileSync(file, 'utf8');
    t = 29 * DAY;
    assert.equal(s.valid(key), true);
    assert.equal(readFileSync(file, 'utf8'), before); // nessun rinnovo
    t = 30 * DAY;
    assert.equal(s.valid(key), false); // scaduta: valid non l'ha rinnovata
    t = 0;
    for (const k of ['constructor', '__proto__', null, undefined, 5]) assert.equal(s.valid(k), false, String(k));
    s.destroy(token);
    assert.equal(s.valid(key), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
