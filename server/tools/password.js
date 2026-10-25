// Imposta o reimposta la password del pannello: npm run password
// La scrive (come impronta scrypt) in config/admin.json, o nel file indicato da SCULTURA_ADMIN.
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { writeAdmin, MIN_PASSWORD } from '../panel/auth.js';

const file = process.env.SCULTURA_ADMIN ?? fileURLToPath(new URL('../../config/admin.json', import.meta.url));
const tty = process.stdin.isTTY === true;
const rl = createInterface({ input: process.stdin, terminal: false });
const lines = rl[Symbol.asyncIterator]();

// Da terminale la password non si vede mentre si scrive.
async function ask(prompt) {
  let onSigint = null;
  if (tty) {
    process.stdout.write(prompt);
    const off = spawnSync('stty', ['-echo'], { stdio: 'inherit' });
    if (off.error || off.status !== 0) {
      throw new Error('non riesco a nascondere la password digitata (stty): operazione annullata');
    }
    // Ctrl+C esce subito: prima si riattiva l'eco del terminale.
    onSigint = () => {
      spawnSync('stty', ['echo'], { stdio: 'inherit' });
      process.stdout.write('\n');
      process.exit(130);
    };
    process.once('SIGINT', onSigint);
  }
  try {
    const { value, done } = await lines.next();
    if (done) throw new Error('nessuna password ricevuta');
    return value;
  } finally {
    if (tty) {
      process.removeListener('SIGINT', onSigint);
      spawnSync('stty', ['echo'], { stdio: 'inherit' });
      process.stdout.write('\n');
    }
  }
}

try {
  const first = await ask(`Nuova password del pannello (almeno ${MIN_PASSWORD} caratteri): `);
  const second = await ask('Ripetila: ');
  if (first !== second) throw new Error('le due password non coincidono');
  await writeAdmin(file, first);
  rl.close();
  console.log(`Password salvata in ${file}.`);
} catch (err) {
  rl.close();
  console.error(`Password non salvata: ${err.message}`);
  process.exit(1);
}
