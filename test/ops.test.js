import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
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
