import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { publishKit, KEEP } from '../../server/tools/kit-publish.js';

const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });

// Finto clone del repository pubblico, con un file vecchio e i file da conservare.
function cloneFinto({ pulito = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'kit-clone-'));
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.email', 'prova@esempio.it');
  git(dir, 'config', 'user.name', 'Prova');
  writeFileSync(join(dir, 'README.md'), '# kit\n');
  writeFileSync(join(dir, 'CNAME'), 'kit.esempio.it\n');
  writeFileSync(join(dir, 'LICENSE'), 'CC BY-NC-SA\n');
  writeFileSync(join(dir, 'vecchio.js'), 'roba di ieri\n');
  mkdirSync(join(dir, 'vecchia-cartella'));
  writeFileSync(join(dir, 'vecchia-cartella', 'dentro.js'), 'roba di ieri\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'primo');
  if (!pulito) writeFileSync(join(dir, 'sporco.txt'), 'non commesso\n');
  return dir;
}

// Finta build: scrive due file al posto del kit vero (la build vera ha i suoi test).
function buildFinta(outDir) {
  return async () => {
    mkdirSync(join(outDir, 'panels'), { recursive: true });
    writeFileSync(join(outDir, 'index.html'), '<!doctype html>\n');
    writeFileSync(join(outDir, 'panels', 'view3d.js'), 'export const a = 1;\n');
    return { outDir, scenes: ['gravita.js'] };
  };
}

function setup(opts = {}) {
  const root = mkdtempSync(join(tmpdir(), 'kit-pub-'));
  mkdirSync(join(root, 'config'));
  const clone = cloneFinto(opts);
  writeFileSync(join(root, 'config', 'kit.json'), JSON.stringify({ publishClone: clone, scenes: ['gravita.js'] }));
  const outDir = join(root, 'kit', 'dist');
  return { root, clone, outDir, build: buildFinta(outDir) };
}

test('pubblicazione: senza un sì non si spinge niente', async () => {
  const { root, clone, build } = setup();
  try {
    const esito = await publishKit({ rootDir: root, build, ask: async () => false, log: { log() {} } });
    assert.equal(esito.pushed, false);
    assert.match(esito.reason, /annullat/i);
    // il clone resta com'era: niente commit nuovi
    assert.equal(git(clone, 'log', '--oneline').trim().split('\n').length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(clone, { recursive: true, force: true });
  }
});

test('pubblicazione: col sì copia il sito, tiene .git, CNAME e README, butta il resto', async () => {
  const { root, clone, build } = setup();
  const comandi = [];
  try {
    const esito = await publishKit({
      rootDir: root,
      build,
      ask: async () => true,
      log: { log() {} },
      push: async (...args) => { comandi.push(args); },
    });
    assert.equal(esito.pushed, true);
    const dentro = readdirSync(clone).sort();
    assert.ok(dentro.includes('index.html'));
    assert.ok(dentro.includes('panels'));
    for (const tenuto of KEEP) assert.ok(dentro.includes(tenuto), `${tenuto} va conservato`);
    assert.ok(dentro.includes('.nojekyll'), 'GitHub Pages non deve passare i file a Jekyll');
    assert.ok(!dentro.includes('vecchio.js'), 'i file vecchi vanno via');
    assert.ok(!dentro.includes('vecchia-cartella'), 'anche le cartelle vecchie');
    assert.equal(readFileSync(join(clone, 'CNAME'), 'utf8'), 'kit.esempio.it\n');
    // commit fatto nel clone, push delegato (una volta sola, senza --force)
    assert.match(git(clone, 'log', '-1', '--pretty=%s'), /[Kk]it/);
    assert.equal(comandi.length, 1);
    assert.ok(!JSON.stringify(comandi).includes('--force'));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(clone, { recursive: true, force: true });
  }
});

test('pubblicazione: clone sporco o inesistente, si ferma e lo dice', async () => {
  const sporco = setup({ pulito: false });
  try {
    await assert.rejects(
      () => publishKit({ rootDir: sporco.root, build: sporco.build, ask: async () => true, log: { log() {} } }),
      /modifiche non salvate/i,
    );
  } finally {
    rmSync(sporco.root, { recursive: true, force: true });
    rmSync(sporco.clone, { recursive: true, force: true });
  }

  const senza = setup();
  rmSync(senza.clone, { recursive: true, force: true });
  try {
    await assert.rejects(
      () => publishKit({ rootDir: senza.root, build: senza.build, ask: async () => true, log: { log() {} } }),
      /non esiste|non è un repository/i,
    );
  } finally {
    rmSync(senza.root, { recursive: true, force: true });
  }
});

test('pubblicazione: se non c\'è niente di nuovo non fa un commit a vuoto', async () => {
  const { root, clone, build } = setup();
  try {
    await publishKit({ rootDir: root, build, ask: async () => true, log: { log() {} }, push: async () => {} });
    const dopoPrimo = git(clone, 'rev-parse', 'HEAD').trim();
    const esito = await publishKit({ rootDir: root, build, ask: async () => true, log: { log() {} }, push: async () => {} });
    assert.equal(git(clone, 'rev-parse', 'HEAD').trim(), dopoPrimo, 'nessun commit nuovo');
    assert.equal(esito.changed, false);
    assert.ok(existsSync(join(clone, 'index.html')));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(clone, { recursive: true, force: true });
  }
});
