import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { createLog } from './log.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const log = createLog({
  // Percorsi assoluti: il profilo di Chrome e i log non devono dipendere dalla cartella corrente.
  dir: resolve(process.env.SCULTURA_LOGS ?? `${root}logs`),
  // Sotto launchd non c'è un terminale: si scrive solo nel file.
  echo: process.stdout.isTTY ? console : null,
});

// Dopo un errore sfuggito lo stato è incerto: si registra e si esce, launchd riavvia il server.
process.on('uncaughtException', (err) => {
  log.error(`Errore non gestito: ${err?.stack ?? err}`);
  process.exit(1);
});
process.on('unhandledRejection', (err) => log.error(`Promessa rifiutata senza gestione: ${err?.stack ?? err}`));

let app = null;
let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    log.info(`Arresto (${signal})`);
    let code = 0;
    try {
      // 10 s: Chrome ha già 5 s di grazia prima del SIGKILL.
      await Promise.race([
        app?.stop(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('arresto oltre 10 s')), 10000).unref()),
      ]);
    } catch (err) {
      log.error(`Errore durante lo spegnimento: ${err.message}`);
      code = 1;
    }
    process.exit(code);
  });
}

try {
  app = createApp({
    configDir: `${root}config`,
    dataDir: resolve(process.env.SCULTURA_DATA ?? `${root}data`),
    sourcesFile: process.env.SCULTURA_SOURCES ?? 'sources.json',
    vx400File: process.env.SCULTURA_VX400 ?? 'vx400.json',
    supervisorFile: process.env.SCULTURA_SUPERVISOR ?? 'supervisor.json',
    rootDir: root,
    kitDir: process.env.SCULTURA_KIT === '1' ? resolve(root, 'kit', 'dist') : null,
    port: Number(process.env.PORT ?? 8080),
    log,
  });
  log.info(`Avvio (Node ${process.version})`);
  await app.start();
} catch (err) {
  log.error(`Avvio non riuscito: ${err.message}`);
  process.exit(1);
}
