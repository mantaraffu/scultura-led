// Manda un comando al renderer attraverso il server locale. Esempi:
//   npm run cmd -- scene barre.js
//   npm run cmd -- testPattern columns      (off per toglierlo)
//   npm run cmd -- softBrightness 0.5
//   npm run cmd -- softBlackout on          (off per toglierlo)
//   npm run cmd -- brightness 0.4          (luminosità a mano fino al prossimo cambio degli orari)
//   npm run cmd -- blackout on             (opera spenta a mano, anche dopo un riavvio; off per riaccendere)
//   npm run cmd -- params '{"speed":1.5}'
//   npm run cmd -- reload
const [command, arg] = process.argv.slice(2);
const port = Number(process.env.PORT ?? 8080);
const body = { command };

switch (command) {
  case 'scene': body.name = arg; break;
  case 'testPattern': body.name = arg === 'off' ? null : arg; break;
  case 'softBrightness': body.value = Number(arg); break;
  case 'softBlackout': body.value = arg === 'on'; break;
  case 'brightness': body.value = Number(arg); break;
  case 'blackout': body.value = arg === 'on'; break;
  case 'params': body.params = JSON.parse(arg ?? '{}'); break;
  case 'reload': break;
  default:
    console.error('Comandi: scene <file> | testPattern <nome|off> | softBrightness <0–1> | softBlackout <on|off> | brightness <0–1> | blackout <on|off> | params <json> | reload');
    process.exit(1);
}

const res = await fetch(`http://127.0.0.1:${port}/api/command`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});
console.log(res.status, await res.text());
