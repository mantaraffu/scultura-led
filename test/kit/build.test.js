import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildKit, KIT_IMPORT_MAP } from '../../server/tools/kit-build.js';

const rootDir = fileURLToPath(new URL('../..', import.meta.url));

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'kit-build-'));
  const configDir = join(root, 'config');
  const scenesDir = join(root, 'scenes');
  mkdirSync(configDir);
  mkdirSync(scenesDir);
  writeFileSync(join(configDir, 'metrics.json'), JSON.stringify({
    temperature: { label: 'Temperatura', unit: 'C', min: -5, max: 40, secret: 'non-pubblicare' },
    pm10: { label: 'PM10', unit: 'ug/m3', min: 0, max: 100, source: 'widata.json' },
  }));
  writeFileSync(join(configDir, 'kit.json'), JSON.stringify({ scenes: ['prova.js'] }));
  writeFileSync(join(scenesDir, 'prova.js'), 'export default { name: "Prova", author: "autore", space: "panorama", metrics: ["pm10"], draw() {} };\n');
  return { root, configDir, scenesDir, outDir: join(root, 'dist') };
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else out.push(path);
  }
  return out;
}

test('la build copia il kit, i moduli dell\'opera e solo le metriche pubbliche', async () => {
  const dirs = setup();
  try {
    await buildKit({ rootDir, ...dirs });
    const built = walk(dirs.outDir).map((p) => relative(dirs.outDir, p).replaceAll('\\', '/'));
    for (const file of [
      'index.html', 'main.js', 'app.js', 'sim.js', 'template.js', 'style.css', 'panels/data.js',
      'lib/renderer/context.js', 'lib/renderer/data.js', 'lib/shared/layout.js', 'lib/shared/aggregate.js',
      'lib/sim/simulator.js', 'lib/metrics.json', 'scene/prova.js',
      'vendor/p5/p5.min.js', 'vendor/htm/standalone.module.js', 'vendor/acorn/acorn.mjs',
      'vendor/codemirror/codemirror.js', 'vendor/codemirror/codemirror.css',
      'vendor/codemirror/addon/edit/closebrackets.js', 'vendor/codemirror/addon/edit/matchbrackets.js',
      'vendor/codemirror/mode/javascript.js',
      'vendor/three/three.module.js', 'vendor/three/three.core.js', 'vendor/three/OrbitControls.js',
      'preview.js', 'panels/view3d.js',
    ]) {
      assert.ok(built.includes(file), file);
    }

    // Del renderer si pubblica solo quello che il kit importa: non il collegamento
    // al server, non i pattern di prova, non la pagina dell'opera.
    const renderer = built.filter((f) => f.startsWith('lib/renderer/')).sort();
    assert.deepEqual(renderer, ['lib/renderer/context.js', 'lib/renderer/data.js']);

    assert.equal(readFileSync(join(dirs.outDir, 'lib', 'shared', 'layout.js'), 'utf8'), readFileSync(join(rootDir, 'shared', 'layout.js'), 'utf8'));
    assert.equal(readFileSync(join(dirs.outDir, 'lib', 'renderer', 'data.js'), 'utf8'), readFileSync(join(rootDir, 'renderer', 'data.js'), 'utf8'));
    assert.equal(readFileSync(join(dirs.outDir, 'lib', 'sim', 'simulator.js'), 'utf8'), readFileSync(join(rootDir, 'server', 'sources', 'simulator.js'), 'utf8'));

    // le librerie incluse devono dichiarare la loro licenza: p5 è LGPL, non MIT
    const licenze = readFileSync(join(dirs.outDir, 'vendor', 'LICENZE.md'), 'utf8');
    assert.match(licenze, /\| p5 \| 1\.11\.13 \| LGPL-2\.1 \|/);
    assert.match(licenze, /\| three \| 0\.186\.1 \| MIT \|/);
    for (const lib of ['codemirror', 'acorn', 'htm']) assert.match(licenze, new RegExp(`\\| ${lib} \\|`));

    const metrics = JSON.parse(readFileSync(join(dirs.outDir, 'lib', 'metrics.json'), 'utf8'));
    assert.deepEqual(metrics.temperature, { label: 'Temperatura', unit: 'C', min: -5, max: 40 });
    assert.deepEqual(Object.keys(metrics.pm10), ['label', 'unit', 'min', 'max']);
    assert.ok(!readFileSync(join(dirs.outDir, 'lib', 'metrics.json'), 'utf8').includes('widata'));

    const html = readFileSync(join(dirs.outDir, 'index.html'), 'utf8');
    assert.match(html, /type="importmap"/);
    const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
    assert.deepEqual(map, KIT_IMPORT_MAP);
    assert.match(html, /vendor\/p5\/p5\.min\.js/);

    const textFiles = walk(dirs.outDir).filter((p) => /\.(?:html|js|css|json)$/.test(p) && !p.includes(`${join(dirs.outDir, 'vendor')}`));
    for (const file of textFiles) {
      const body = readFileSync(file, 'utf8');
      for (const bad of ['cdn.jsdelivr', 'unpkg.com', 'cdnjs.cloudflare.com', 'esm.sh', 'https://cdn.', 'widata', 'admin', '192.168.']) {
        assert.ok(!body.includes(bad), `${file}: ${bad}`);
      }
    }

    const names = walk(dirs.outDir).map((p) => p.split(/[/\\]/).pop());
    for (const bad of ['widata.json', 'admin.json', 'sources.json', 'store.db', 'sessions.json']) {
      assert.ok(!names.includes(bad), bad);
    }
  } finally {
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('la build scrive l\'elenco delle scene pubblicate, leggendolo dalle scene stesse', async () => {
  const dirs = setup();
  try {
    await buildKit({ rootDir, ...dirs });
    const elenco = JSON.parse(readFileSync(join(dirs.outDir, 'scene', 'elenco.json'), 'utf8'));
    assert.deepEqual(elenco, [{
      file: 'prova.js', name: 'Prova', author: 'autore', space: 'panorama', metrics: ['pm10'],
    }]);
    // il codice della scena resta quello vero, parola per parola
    assert.equal(
      readFileSync(join(dirs.outDir, 'scene', 'prova.js'), 'utf8'),
      readFileSync(join(dirs.scenesDir, 'prova.js'), 'utf8'),
    );
  } finally {
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('senza scene pubblicate non c\'è la cartella scene/', async () => {
  const dirs = setup();
  try {
    writeFileSync(join(dirs.configDir, 'kit.json'), JSON.stringify({ scenes: [] }));
    await buildKit({ rootDir, ...dirs });
    const built = walk(dirs.outDir).map((p) => relative(dirs.outDir, p).replaceAll('\\', '/'));
    assert.ok(!built.some((f) => f.startsWith('scene/')), 'niente cartella scene/');
  } finally {
    rmSync(dirs.root, { recursive: true, force: true });
  }
});

test('kit/index.html: import map e fogli di stile coerenti con la build', () => {
  const html = readFileSync(join(rootDir, 'kit', 'index.html'), 'utf8');
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(map, KIT_IMPORT_MAP, 'la pagina sorgente punta dove punta la build');
  // Il foglio del kit deve venire dopo quello di CodeMirror, altrimenti l'editor resta chiaro.
  const fogli = [...html.matchAll(/<link[^>]+href="([^"]+\.css)"/g)].map((m) => m[1]);
  assert.ok(
    fogli.findIndex((f) => f.includes('codemirror')) < fogli.findIndex((f) => f.endsWith('style.css')),
    `style.css va caricato dopo codemirror.css: ${fogli.join(', ')}`,
  );
});

test('la build rifiuta una scena fuori da scenes/', async () => {
  const dirs = setup();
  try {
    writeFileSync(join(dirs.configDir, 'kit.json'), JSON.stringify({ scenes: ['../segreto.js'] }));
    await assert.rejects(() => buildKit({ rootDir, ...dirs }), /scena non valida/);
  } finally {
    rmSync(dirs.root, { recursive: true, force: true });
  }
});
