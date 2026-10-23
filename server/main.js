import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';

const root = fileURLToPath(new URL('..', import.meta.url));
const app = createApp({
  configDir: `${root}config`,
  dataDir: `${root}data`,
  port: Number(process.env.PORT ?? 8080),
});

await app.start();

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, async () => {
    await app.stop();
    process.exit(0);
  });
}
