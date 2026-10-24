// Controllo in sola lettura di un VX400: risponde? che modello è? cosa dice l'ingresso?
//   npm run vx400:check -- 192.168.0.10 [5200]
import { fileURLToPath } from 'node:url';
import { connectVx400 } from '../vx400/client.js';
import { commands } from '../vx400/protocol.js';

const MODELS = { '1162': 'VX400' };

export async function checkVx400({ host, port = 5200, connect = connectVx400 }) {
  const conn = await connect({ host, port, timeoutMs: 2000 });
  try {
    const model = (await conn.request(commands.ping())).toString('hex');
    let inputStatus = null;
    let inputError = null;
    try {
      inputStatus = (await conn.request(commands.inputStatus())).toString('hex');
    } catch (err) {
      inputError = err.message;
    }
    return { model, modelName: MODELS[model] ?? 'sconosciuto', inputStatus, inputError };
  } finally {
    conn.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [host, portArg] = process.argv.slice(2);
  const port = portArg === undefined ? 5200 : Number(portArg);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('Uso: npm run vx400:check -- <indirizzo> [porta]  (porta: intero da 1 a 65535)');
    process.exit(1);
  }
  try {
    const r = await checkVx400({ host, port });
    console.log(`Risponde. Modello: ${r.model} (${r.modelName})`);
    console.log(r.inputError ? `Stato ingresso non letto: ${r.inputError}` : `Stato ingresso (esadecimale): ${r.inputStatus}`);
  } catch (err) {
    console.error(`Il VX400 su ${host}:${port} non risponde.`);
    console.error('Controlla: Mac sulla stessa rete? indirizzo IP letto dal pannello frontale del VX400? porta 5200? cavo di rete collegato?');
    console.error(`Dettaglio: ${err.message}`);
    process.exit(1);
  }
}
