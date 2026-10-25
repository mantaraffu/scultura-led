import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = fileURLToPath(new URL('..', import.meta.url)).replace(/\/$/, '');
const bash = (...args) => spawnSync('bash', args, { cwd: repo, encoding: 'utf8' });

test('script senza errori di sintassi', () => {
  for (const f of ['ops/install.sh', 'ops/setup-macos.sh']) assert.equal(bash('-n', f).status, 0, f);
});

test('install.sh --print: plist valido con node e cartella del progetto', () => {
  const r = bash('ops/install.sh', '--print');
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.includes('__'), false);
  assert.ok(r.stdout.includes(`<string>${repo}/server/main.js</string>`));
  assert.ok(r.stdout.includes('<key>KeepAlive</key>'));
  const dir = mkdtempSync(join(tmpdir(), 'plist-'));
  try {
    const file = join(dir, 'a.plist');
    writeFileSync(file, r.stdout);
    assert.equal(spawnSync('plutil', ['-lint', file]).status, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('setup-macos.sh --dry-run elenca i passi senza eseguirli', () => {
  const r = bash('ops/setup-macos.sh', '--dry-run');
  assert.equal(r.status, 0, r.stderr);
  for (const line of ['pmset -a autorestart 1', 'softwareupdate --schedule off', 'scultura ALL=(root) NOPASSWD: /sbin/shutdown -r now']) {
    assert.ok(r.stdout.includes(line), line);
  }
  assert.ok(bash('ops/setup-macos.sh', '--dry-run', 'prova').stdout.includes('prova ALL=(root) NOPASSWD: /sbin/shutdown -r now'));
});

test('setup-macos.sh: --dry-run in qualunque posizione; argomenti in più o sconosciuti → uscita 2', () => {
  const after = bash('ops/setup-macos.sh', 'scultura', '--dry-run');
  assert.equal(after.status, 0, after.stderr);
  assert.ok(after.stdout.includes('scultura ALL=(root) NOPASSWD: /sbin/shutdown -r now'));
  assert.equal(after.stdout.includes('+ '), false); // nessun comando eseguito, solo stampati
  for (const args of [['--dry-run', 'a', 'b'], ['--dry-run', '--forza'], ['--dry-run', '-x', 'scultura']]) {
    const r = bash('ops/setup-macos.sh', ...args);
    assert.equal(r.status, 2, args.join(' '));
    assert.equal(r.stdout, '', args.join(' '));
  }
});

test('setup-macos.sh: nome utente non valido rifiutato (ALL, %admin, ...)', () => {
  for (const name of ['ALL', '%admin', 'a b', 'root,ALL', '1utente', '']) {
    const r = bash('ops/setup-macos.sh', '--dry-run', name);
    assert.notEqual(r.status, 0, name);
    assert.equal(r.stdout, '', name);
    assert.match(r.stderr, /nome utente/, name);
  }
  assert.equal(bash('ops/setup-macos.sh', '--dry-run', 'utente_2-b').status, 0);
});

test('setup-macos.sh: preferenze utente con sudo -H; file temporaneo rimosso all\'uscita', () => {
  const r = bash('ops/setup-macos.sh', '--dry-run');
  assert.ok(r.stdout.includes('sudo -H -u scultura defaults -currentHost write com.apple.screensaver idleTime -int 0'));
  assert.ok(r.stdout.includes('sudo -H -u scultura defaults write com.google.Keystone.Agent checkInterval 0'));
  const script = readFileSync(join(repo, 'ops/setup-macos.sh'), 'utf8');
  assert.match(script, /trap 'rm -f "\$TMP"' EXIT/);
  assert.match(script, /id -u "\$USER_NAME"/);
});
