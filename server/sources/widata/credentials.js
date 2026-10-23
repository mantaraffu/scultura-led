import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

// Legge le credenziali. I messaggi d'errore non contengono mai il testo del file né il percorso assoluto.
export function loadCredentials(configDir, fileName) {
  const file = join(configDir, fileName);
  if (!existsSync(file)) throw new Error(`Credenziali WiData mancanti: ${fileName}`);
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    throw new Error(`Credenziali WiData non valide: ${fileName} non è JSON valido`);
  }
  const { email, password } = data ?? {};
  if (typeof email !== 'string' || email === '' || typeof password !== 'string' || password === '') {
    throw new Error(`Credenziali WiData incomplete in ${fileName}`);
  }
  return { email, password };
}
