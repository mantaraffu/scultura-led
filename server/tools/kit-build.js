import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const KIT_IMPORT_MAP = {
  imports: {
    '#preact': './vendor/htm/standalone.module.js',
    '#acorn': './vendor/acorn/acorn.mjs',
    '#shared/': './lib/shared/',
    '#renderer/': './lib/renderer/',
    '#sim': './lib/sim/simulator.js',
    '#three': './vendor/three/three.module.js',
    '#three/controls': './vendor/three/OrbitControls.js',
    // OrbitControls importa "three" per nome: senza questa riga non si carica.
    three: './vendor/three/three.module.js',
  },
};

// Le librerie che finiscono nel sito, con la loro licenza: p5 è LGPL, non si può
// coprire con la licenza del kit. L'elenco si pubblica insieme al sito.
const VENDOR_LICENSES = [
  ['p5', 'LGPL-2.1', 'https://p5js.org', 'inclusa senza modifiche come vendor/p5/p5.min.js'],
  ['three', 'MIT', 'https://threejs.org', 'vendor/three/'],
  ['codemirror', 'MIT', 'https://codemirror.net/5/', 'vendor/codemirror/'],
  ['acorn', 'MIT', 'https://github.com/acornjs/acorn', 'vendor/acorn/'],
  ['htm', 'Apache-2.0', 'https://github.com/developit/htm', 'vendor/htm/, con preact (MIT) già dentro'],
];

const VENDORS = [
  ['p5/lib/p5.min.js', 'vendor/p5/p5.min.js'],
  ['htm/preact/standalone.module.js', 'vendor/htm/standalone.module.js'],
  ['codemirror/lib/codemirror.js', 'vendor/codemirror/codemirror.js'],
  ['codemirror/lib/codemirror.css', 'vendor/codemirror/codemirror.css'],
  ['codemirror/addon/edit/closebrackets.js', 'vendor/codemirror/addon/edit/closebrackets.js'],
  ['codemirror/addon/edit/matchbrackets.js', 'vendor/codemirror/addon/edit/matchbrackets.js'],
  ['codemirror/mode/javascript/javascript.js', 'vendor/codemirror/mode/javascript.js'],
  ['acorn/dist/acorn.mjs', 'vendor/acorn/acorn.mjs'],
  ['three/build/three.module.js', 'vendor/three/three.module.js'],
  ['three/build/three.core.js', 'vendor/three/three.core.js'], // three.module.js lo importa accanto a sé
  ['three/examples/jsm/controls/OrbitControls.js', 'vendor/three/OrbitControls.js'],
];

// Del renderer il kit usa solo questi due moduli: il resto (collegamento al server,
// pattern di prova, pagina dell'opera) non ha motivo di finire in un sito pubblico.
const RENDERER_FILES = ['context.js', 'data.js'];

// Copia i file chiesti e controlla che i loro import relativi esistano nel sito:
// se domani `context.js` importasse qualcos'altro, la build lo dice subito.
async function copyModules(fromDir, toDir, files, outDir) {
  await mkdir(toDir, { recursive: true });
  for (const name of files) {
    const code = await readFile(join(fromDir, name), 'utf8');
    for (const [, target] of code.matchAll(/(?:^|\s)(?:import|export)[^'"]*?from\s*['"](\.[^'"]+)['"]/g)) {
      const resolved = resolve(toDir, target);
      if (!existsSync(resolved)) {
        throw new Error(`${name} importa ${target}, che non è nel kit: aggiungilo alla build`);
      }
      if (!resolved.startsWith(resolve(outDir))) throw new Error(`${name} importa fuori dal kit: ${target}`);
    }
    await copyFile(join(fromDir, name), join(toDir, name));
  }
}

async function copyTree(from, to, skip = new Set()) {
  if (skip.has(resolve(from))) return;
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.')) continue;
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) await copyTree(source, target, skip);
    else if (entry.isFile()) await copyFile(source, target);
  }
}

function slimMetrics(metrics) {
  const out = {};
  for (const [name, def] of Object.entries(metrics ?? {})) {
    out[name] = {
      label: def?.label ?? '',
      unit: def?.unit ?? '',
      min: def?.min ?? 0,
      max: def?.max ?? 1,
    };
  }
  return out;
}

// Elenco delle librerie incluse, con versione presa da node_modules: se una libreria
// cambia versione o licenza, il file pubblicato lo dice senza che nessuno se lo ricordi.
async function vendorLicenses(rootDir) {
  const righe = [];
  for (const [name, licenza, sito, dove] of VENDOR_LICENSES) {
    const pkg = await readJson(join(rootDir, 'node_modules', name, 'package.json'), {});
    const dichiarata = typeof pkg.license === 'string' ? pkg.license : licenza;
    righe.push(`| ${name} | ${pkg.version ?? '?'} | ${dichiarata} | ${sito} | ${dove} |`);
  }
  return [
    '# Librerie incluse nel kit',
    '',
    'Il sito non chiama nessun server esterno: queste librerie sono copiate qui dentro,',
    'senza modifiche, e restano dei loro autori con le loro licenze.',
    '',
    '| Libreria | Versione | Licenza | Sito | Dove |',
    '|---|---|---|---|---|',
    ...righe,
    '',
    'Il codice del kit (tutto il resto) sta nel file LICENSE alla radice.',
    '',
  ].join('\n');
}

async function readJson(file, fallback) {
  if (!existsSync(file)) return fallback;
  return JSON.parse(await readFile(file, 'utf8'));
}

function rewriteImportMap(html) {
  const re = /<script type="importmap">[\s\S]*?<\/script>/;
  if (!re.test(html)) throw new Error('kit/index.html: manca l\'import map');
  return html.replace(re, `<script type="importmap">${JSON.stringify(KIT_IMPORT_MAP, null, 2)}</script>`);
}

export async function buildKit({
  rootDir = resolve(join(import.meta.dirname, '..', '..')),
  kitDir = join(rootDir, 'kit'),
  configDir = join(rootDir, 'config'),
  scenesDir = join(rootDir, 'scenes'),
  outDir = join(kitDir, 'dist'),
} = {}) {
  const metrics = await readJson(join(configDir, 'metrics.json'), {});
  const config = await readJson(join(configDir, 'kit.json'), { scenes: [] });
  const scenes = Array.isArray(config.scenes) ? config.scenes : [];
  for (const file of scenes) {
    if (typeof file !== 'string' || basename(file) !== file || !file.endsWith('.js')) {
      throw new Error(`config/kit.json: scena non valida: ${file}`);
    }
    if (!existsSync(join(scenesDir, file))) throw new Error(`config/kit.json: scena mancante: ${file}`);
  }

  await rm(outDir, { recursive: true, force: true });
  await mkdir(outDir, { recursive: true });
  await copyTree(kitDir, outDir, new Set([resolve(outDir), resolve(kitDir, 'dist')]));

  await copyTree(join(rootDir, 'shared'), join(outDir, 'lib', 'shared'));
  await copyModules(join(rootDir, 'renderer'), join(outDir, 'lib', 'renderer'), RENDERER_FILES, outDir);
  await mkdir(join(outDir, 'lib', 'sim'), { recursive: true });
  await copyFile(join(rootDir, 'server', 'sources', 'simulator.js'), join(outDir, 'lib', 'sim', 'simulator.js'));
  await writeFile(join(outDir, 'lib', 'metrics.json'), `${JSON.stringify(slimMetrics(metrics), null, 2)}\n`);

  for (const [from, to] of VENDORS) {
    const target = join(outDir, to);
    await mkdir(resolve(target, '..'), { recursive: true });
    await copyFile(join(rootDir, 'node_modules', from), target);
  }
  await writeFile(join(outDir, 'vendor', 'LICENZE.md'), await vendorLicenses(rootDir));

  if (scenes.length > 0) {
    await mkdir(join(outDir, 'scene'), { recursive: true });
    const elenco = [];
    for (const file of scenes) {
      await copyFile(join(scenesDir, file), join(outDir, 'scene', file));
      // Nome e spazio si leggono caricando la scena, non col regex: `metrics` può essere
      // calcolato (vedi didascalia.js). Nel kit `osserva()` c'è, qui no: va messo.
      globalThis.osserva ??= () => {};
      const mod = await import(pathToFileURL(join(scenesDir, file)).href);
      const scene = mod.default ?? {};
      elenco.push({
        file,
        name: typeof scene.name === 'string' ? scene.name : file,
        author: typeof scene.author === 'string' ? scene.author : '',
        space: scene.space === 'panorama' ? 'panorama' : 'strip',
        metrics: Array.isArray(scene.metrics) ? scene.metrics.filter((m) => typeof m === 'string') : [],
      });
    }
    await writeFile(join(outDir, 'scene', 'elenco.json'), `${JSON.stringify(elenco, null, 2)}\n`);
  }

  const indexPath = join(outDir, 'index.html');
  await writeFile(indexPath, rewriteImportMap(await readFile(indexPath, 'utf8')));

  return { outDir, scenes: [...scenes] };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  buildKit()
    .then(({ outDir, scenes }) => {
      console.log(`Kit costruito in ${outDir}`);
      console.log(scenes.length === 0 ? 'Nessuna scena dell\'opera pubblicata.' : `Scene: ${scenes.join(', ')}`);
    })
    .catch((err) => {
      console.error(`Build del kit non riuscita: ${err.message}`);
      process.exit(1);
    });
}
