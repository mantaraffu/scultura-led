// Protocollo di controllo NovaStar VX400 (TCP 5200). Dopo l'intestazione (55 aa le richieste, aa 55 le risposte):
// [0] ack, [1] numero di serie, [2] sorgente, [3] destinazione, [4] tipo di dispositivo, [5] porta,
// [6-7] scheda, [8] codice (1 scrive, 0 legge), [9] riservato, [10-13] registro (LE), [14-15] lunghezza dati (LE),
// poi i dati e il checksum (somma dei byte dopo l'intestazione + 0x5555, LE).

export const REQUEST = [0x55, 0xaa];
export const RESPONSE = [0xaa, 0x55];
const HEADER = 18;
const MAX_DATA = 1024;

const hex = (s) => s.split(' ').map((h) => parseInt(h, 16));

// Corpi della spec §7, con il numero di serie a 0.
const BODIES = {
  ping: hex('00 00 fe 00 00 00 00 00 00 00 02 00 00 00 02 00'),
  brightness: hex('00 00 fe ff 01 ff ff ff 01 00 01 00 00 02 01 00'),
  display: hex('00 00 fe 00 00 00 00 00 01 00 04 00 00 13 02 00'),
  preset: hex('00 00 fe 00 00 00 00 00 01 00 00 01 51 13 01 00'),
  inputStatus: hex('00 00 fe 00 00 00 00 00 00 00 01 00 01 13 00 01'),
};
const MODES = { normal: 0x03, freeze: 0x04, blackout: 0x05 };

function byte(name, v, max = 255) {
  if (!Number.isInteger(v) || v < 0 || v > max) throw new RangeError(`${name}: intero da 0 a ${max}`);
  return v;
}

export function checksum(body) {
  let sum = 0x5555;
  for (const b of body) sum += b;
  sum &= 0xffff;
  return [sum & 0xff, sum >> 8];
}

export const commands = {
  ping: () => [...BODIES.ping],
  brightness: (level) => [...BODIES.brightness, byte('luminosità', level)],
  display(mode) {
    if (!Object.hasOwn(MODES, mode)) throw new RangeError(`modalità ${mode} sconosciuta (normal, freeze, blackout)`);
    return [...BODIES.display, MODES[mode], 0x00];
  },
  testPattern: (t) => [...BODIES.display, 0x06, byte('pattern', t)],
  preset: (n) => [...BODIES.preset, byte('preset', n, 9)],
  inputStatus: () => [...BODIES.inputStatus],
};

// Luminosità 0–1 → valore del controller 0–255.
export const levelOf = (fraction) => Math.round(Math.min(1, Math.max(0, fraction)) * 255);

export function encode(body, serial) {
  const b = [...body];
  b[1] = serial & 0xff;
  return Buffer.from([...REQUEST, ...b, ...checksum(b)]);
}

// header: i primi 14 byte del corpo della richiesta (fino al registro compreso).
export function encodeResponse(header, { ack = 0, data = [] } = {}) {
  const b = [...header.subarray(0, 14)];
  b[0] = ack;
  b.push(data.length & 0xff, data.length >> 8, ...data);
  return Buffer.from([...RESPONSE, ...b, ...checksum(b)]);
}

// Quanti byte di dati può avere un frame: le richieste di lettura non ne hanno; le risposte alle scritture
// si accettano con o senza dati.
function dataSizes(requests, code, length) {
  if (requests) return [code === 1 ? length : 0];
  return code === 1 ? [length, 0] : [length];
}

// Parser a flusso: restituisce i frame completi e validi, scarta i byte spuri.
export function createParser({ requests = false } = {}) {
  const magic = requests ? REQUEST : RESPONSE;
  let buf = Buffer.alloc(0);
  return function push(chunk) {
    buf = Buffer.concat([buf, chunk]);
    const frames = [];
    while (buf.length >= HEADER + 2) {
      if (buf[0] !== magic[0] || buf[1] !== magic[1]) {
        buf = buf.subarray(1);
        continue;
      }
      const code = buf[10];
      const length = buf.readUInt16LE(16);
      if (length > MAX_DATA) {
        buf = buf.subarray(1);
        continue;
      }
      let found = null;
      let waiting = false;
      for (const size of dataSizes(requests, code, length)) {
        const total = HEADER + size + 2;
        if (buf.length < total) {
          waiting = true;
          continue;
        }
        const body = buf.subarray(2, total - 2);
        const [lo, hi] = checksum(body);
        if (buf[total - 2] === lo && buf[total - 1] === hi) {
          found = { body, total };
          break;
        }
      }
      if (found) {
        const { body, total } = found;
        frames.push({
          ack: body[0],
          serial: body[1],
          code: body[8],
          register: body.readUInt32LE(10),
          length,
          data: Buffer.from(body.subarray(16)),
          header: Buffer.from(body.subarray(0, 14)),
        });
        buf = buf.subarray(total);
      } else if (waiting) {
        break;
      } else {
        buf = buf.subarray(1);
      }
    }
    return frames;
  };
}
