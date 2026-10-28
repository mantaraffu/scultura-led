import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { cp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { buildKit } from './kit-build.js';

const run = promisify(execFile);

// Nel clone pubblico questi file non li scrive la build: restano come sono.
export const KEEP = ['.git', 'CNAME', 'README.md', 'LICENSE'];

const git = async (cwd, ...args) => (await run('git', args, { cwd })).stdout;

async function pushReale(cwd, branch) {
  await git(cwd, 'push', 'origin', branch); // mai --force: il kit pubblico non si riscrive
}

async function chiedi(domanda) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const risposta = (await rl.question(domanda)).trim().toLowerCase();
    return risposta === 's' || risposta === 'si' || risposta === 'sì';
  } finally {
    rl.close();
  }
}

// Copia il sito costruito nel clone del repository pubblico e, solo dopo un sì,
// fa commit e push. Il repository pubblico contiene soltanto `kit/dist/`: niente
// configurazioni, niente dati, niente del resto dell'opera.
export async function publishKit({
  rootDir = resolve(join(import.meta.dirname, '..', '..')),
  build = buildKit,
  ask = chiedi,
  push = pushReale,
  log = console,
  confirmed = false,
} = {}) {
  const config = JSON.parse(await readFile(join(rootDir, 'config', 'kit.json'), 'utf8'));
  const cloneOption = config.publishClone ?? '../scultura-led-kit';
  const clone = isAbsolute(cloneOption) ? cloneOption : resolve(rootDir, cloneOption);

  if (!existsSync(clone)) throw new Error(`Il clone del kit non esiste: ${clone}. Clonalo e riprova.`);
  if (!existsSync(join(clone, '.git'))) throw new Error(`${clone} non è un repository git.`);
  const sporco = (await git(clone, 'status', '--porcelain')).trim();
  if (sporco) throw new Error(`Il clone ha modifiche non salvate:\n${sporco}\nSistemalo prima di pubblicare.`);

  const { outDir, scenes } = await build({ rootDir });

  // Svuota il clone tranne quello che non viene dalla build.
  for (const entry of await readdir(clone)) {
    if (KEEP.includes(entry)) continue;
    await rm(join(clone, entry), { recursive: true, force: true });
  }
  await cp(outDir, clone, { recursive: true });
  // Senza questo file GitHub Pages passa il sito a Jekyll, che si mangia quel che non capisce.
  await writeFile(join(clone, '.nojekyll'), '');

  await git(clone, 'add', '-A');
  const diff = (await git(clone, 'status', '--porcelain')).trim();
  log.log(diff ? `Cambia questo nel kit pubblico:\n${diff}` : 'Il kit pubblico è già aggiornato.');
  if (!diff) return { pushed: false, changed: false, clone, scenes, reason: 'niente di nuovo' };

  const quante = scenes.length === 0 ? 'nessuna scena dell\'opera' : `scene: ${scenes.join(', ')}`;
  log.log(`Destinazione: ${clone} (${quante}).`);
  const ok = confirmed || await ask('Pubblico? s/N ');
  if (!ok) {
    await git(clone, 'reset', '--hard', 'HEAD');
    return { pushed: false, changed: true, clone, scenes, reason: 'annullato dall\'autore' };
  }

  const data = new Date().toISOString().slice(0, 10);
  await git(clone, 'commit', '-m', `Kit delle scene aggiornato (${data})`);
  const branch = (await git(clone, 'rev-parse', '--abbrev-ref', 'HEAD')).trim();
  await push(clone, branch);
  log.log('Pubblicato.');
  return { pushed: true, changed: true, clone, scenes, branch };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  publishKit({ confirmed: process.argv.includes('--conferma') })
    .then((esito) => {
      if (!esito.pushed) console.log(`Non pubblicato: ${esito.reason}.`);
      process.exit(0);
    })
    .catch((err) => {
      console.error(`Pubblicazione non riuscita: ${err.message}`);
      process.exit(1);
    });
}
