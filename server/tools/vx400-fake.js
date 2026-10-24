// Finto VX400 per provare l'app senza controller: npm run vx400:fake (porta 15200, o PORT).
import { createFakeVx400 } from '../vx400/fake.js';

const fake = createFakeVx400({ port: Number(process.env.PORT ?? 15200) });
const port = await fake.listen();
console.log(`Finto VX400 in ascolto su 127.0.0.1:${port}`);

let seen = 0;
setInterval(() => {
  for (const r of fake.requests.slice(seen)) {
    const kind = r.code === 1 ? 'scrive' : 'legge';
    console.log(`${kind} registro 0x${r.register.toString(16).padStart(8, '0')} ${r.data.toString('hex')} → stato ${JSON.stringify(fake.state)}`);
  }
  seen = fake.requests.length;
}, 200);

process.on('SIGINT', async () => {
  await fake.close();
  process.exit(0);
});
