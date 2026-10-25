import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const app = createApp({
  configDir: `${root}config`,
  dataDir: process.env.SCULTURA_DATA ?? `${root}data`,
  sourcesFile: process.env.SCULTURA_SOURCES ?? 'sources.json',
  vx400File: process.env.SCULTURA_VX400 ?? 'vx400.json',
  supervisorFile: process.env.SCULTURA_SUPERVISOR ?? 'supervisor.json',
  rootDir: root,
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
