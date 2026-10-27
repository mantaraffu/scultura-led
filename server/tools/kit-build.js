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
  },
};

const VENDORS = [
  ['p5/lib/p5.min.js', 'vendor/p5/p5.min.js'],
  ['htm/preact/standalone.module.js', 'vendor/htm/standalone.module.js'],
  ['codemirror/lib/codemirror.js', 'vendor/codemirror/codemirror.js'],
  ['codemirror/lib/codemirror.css', 'vendor/codemirror/codemirror.css'],
  ['codemirror/addon/edit/closebrackets.js', 'vendor/codemirror/addon/edit/closebrackets.js'],
  ['codemirror/addon/edit/matchbrackets.js', 'vendor/codemirror/addon/edit/matchbrackets.js'],
  ['codemirror/mode/javascript/javascript.js', 'vendor/codemirror/mode/javascript.js'],
  ['acorn/dist/acorn.mjs', 'vendor/acorn/acorn.mjs'],
];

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

  await copyTree(join(rootDir, 'renderer'), join(outDir, 'lib', 'renderer'));
  await copyTree(join(rootDir, 'shared'), join(outDir, 'lib', 'shared'));
  await mkdir(join(outDir, 'lib', 'sim'), { recursive: true });
  await copyFile(join(rootDir, 'server', 'sources', 'simulator.js'), join(outDir, 'lib', 'sim', 'simulator.js'));
  await writeFile(join(outDir, 'lib', 'metrics.json'), `${JSON.stringify(slimMetrics(metrics), null, 2)}\n`);

  for (const [from, to] of VENDORS) {
    const target = join(outDir, to);
    await mkdir(resolve(target, '..'), { recursive: true });
    await copyFile(join(rootDir, 'node_modules', from), target);
  }

  if (scenes.length > 0) {
    await mkdir(join(outDir, 'scene'), { recursive: true });
    for (const file of scenes) await copyFile(join(scenesDir, file), join(outDir, 'scene', file));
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
