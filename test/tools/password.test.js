import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readAdmin, verifyPassword } from '../../server/panel/auth.js';

const tool = fileURLToPath(new URL('../../server/tools/password.js', import.meta.url));
const run = (file, input) => spawnSync(process.execPath, [tool], { input, env: { ...process.env, SCULTURA_ADMIN: file }, encoding: 'utf8' });

test('npm run password: salva la password se è ripetuta uguale', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pwd-'));
  try {
    const file = join(dir, 'admin.json');
    const ok = run(file, 'password-nuova-1\npassword-nuova-1\n');
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(await verifyPassword('password-nuova-1', readAdmin(file).hash), true);
    const diff = run(file, 'password-nuova-2\naltra-password-2\n');
    assert.equal(diff.status, 1);
    assert.match(diff.stderr, /non coincidono/);
    const short = run(file, 'corta\ncorta\n');
    assert.equal(short.status, 1);
    assert.match(short.stderr, /almeno 10/);
    assert.equal(await verifyPassword('password-nuova-1', readAdmin(file).hash), true); // la vecchia resta
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
