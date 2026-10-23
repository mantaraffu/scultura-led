import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const app = createApp({
  configDir: `${root}config`,
  dataDir: `${root}data`,
  port: Number(process.env.PORT ?? 8080),
});

await app.start();

let stopping = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    let code = 0;
    try {
      await app.stop();
    } catch (err) {
      console.error(`Errore durante lo spegnimento: ${err.message}`);
      code = 1;
    } finally {
      process.exit(code);
    }
  });
}
