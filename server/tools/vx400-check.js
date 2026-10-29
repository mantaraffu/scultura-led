// Controllo in sola lettura del controller dei LED: risponde? che modello è? cosa dice l'ingresso?
//   npm run vx400:check -- 192.168.0.10 [5200]          VX400 via rete
//   npm run vx400:check -- /dev/cu.usbserial-XXXX       MCTRL660 via USB (1 Mbit/s)
import { fileURLToPath } from 'node:url';
import { connectVx400, connectSerial } from '../vx400/client.js';
import { commands } from '../vx400/protocol.js';

// Risposta al ping (registro 0x02) di ciascun controller provato.
const MODELS = { '1162': 'VX400', '0111': 'MCTRL660' };

export async function checkVx400({ host, port = 5200, path = null, connect = path ? connectSerial : connectVx400 }) {
  const conn = await connect(path ? { path, timeoutMs: 2000 } : { host, port, timeoutMs: 2000 });
  try {
    const model = (await conn.request(commands.ping())).toString('hex');
    let inputStatus = null;
    let inputError = null;
    // L'MCTRL660 non ha lo stato degli ingressi del VX400.
    if (MODELS[model] === 'MCTRL660') return { model, modelName: MODELS[model], inputStatus, inputError: 'non disponibile su MCTRL660' };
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
  const path = host?.startsWith('/dev/') ? host : null;
  const port = portArg === undefined ? 5200 : Number(portArg);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('Uso: npm run vx400:check -- <indirizzo> [porta]  (porta: intero da 1 a 65535)');
    console.error('     npm run vx400:check -- /dev/cu.usbserial-XXXX  (MCTRL660 via USB)');
    process.exit(1);
  }
  try {
    const r = await checkVx400(path ? { path } : { host, port });
    console.log(`Risponde. Modello: ${r.model} (${r.modelName})`);
    console.log(r.inputError ? `Stato ingresso non letto: ${r.inputError}` : `Stato ingresso (esadecimale): ${r.inputStatus}`);
  } catch (err) {
    if (path) {
      console.error(`Il controller su ${path} non risponde.`);
      console.error('Controlla: cavo USB nella presa "TO PC"? controller acceso? porta giusta (ls /dev/cu.usbserial-*)? NovaLCT chiuso?');
    } else {
      console.error(`Il VX400 su ${host}:${port} non risponde.`);
      console.error('Controlla: Mac sulla stessa rete? indirizzo IP letto dal pannello frontale del VX400? porta 5200? cavo di rete collegato?');
    }
    console.error(`Dettaglio: ${err.message}`);
    process.exit(1);
  }
}
