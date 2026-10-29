import { createConnection } from 'node:net';
import { encode, createParser } from './protocol.js';

// Una connessione al controller (socket TCP o porta seriale): una richiesta alla volta,
// risposta attesa entro timeoutMs.
function wrap(socket, timeoutMs) {
  const push = createParser();
  const closeListeners = [];
  let serial = 0;
  let current = null; // { serial, resolve, reject, timer }
  let queue = Promise.resolve();
  let closed = false;
  let reason = null; // perché si è chiusa, se l'abbiamo chiusa noi

  function settle(err, data) {
    if (!current) return;
    const { resolve, reject, timer } = current;
    current = null;
    clearTimeout(timer);
    if (err) reject(err);
    else resolve(data);
  }

  socket.on('data', (chunk) => {
    for (const frame of push(chunk)) {
      if (!current || frame.serial !== current.serial) continue;
      if (frame.ack !== 0) settle(new Error(`VX400: ack 0x${frame.ack.toString(16).padStart(2, '0')}`));
      else settle(null, frame.data);
    }
  });
  socket.on('error', () => {}); // segue sempre 'close'
  socket.on('close', () => {
    closed = true;
    reason ??= new Error('VX400: connessione chiusa');
    settle(reason);
    for (const fn of closeListeners.splice(0)) fn(reason);
  });

  function send(body) {
    return new Promise((resolve, reject) => {
      if (closed) return reject(new Error('VX400: connessione chiusa'));
      serial = (serial + 1) & 0xff;
      const timer = setTimeout(() => {
        reason = new Error(`VX400: nessuna risposta entro ${timeoutMs} ms`);
        settle(reason);
        socket.destroy(); // lo scambio potrebbe essersi sfasato: si riparte da una connessione nuova
      }, timeoutMs);
      current = { serial, resolve, reject, timer };
      socket.write(encode(body, serial));
    });
  }

  return {
    request(body) {
      const result = queue.then(() => send(body));
      queue = result.catch(() => {});
      return result;
    },
    onClose(fn) {
      if (closed) fn(reason);
      else closeListeners.push(fn);
    },
    close() {
      socket.destroy();
    },
    get closed() {
      return closed;
    },
  };
}

export function connectVx400({ host, port = 5200, timeoutMs = 2000, connectTimeoutMs = 5000 }) {
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port });
    socket.setNoDelay(true);
    const fail = (err) => {
      clearTimeout(timer);
      reject(new Error(`VX400 ${host}:${port}: ${err.message}`));
    };
    const timer = setTimeout(() => socket.destroy(new Error('connessione scaduta')), connectTimeoutMs);
    socket.once('error', fail);
    socket.once('connect', () => {
      clearTimeout(timer);
      socket.removeListener('error', fail);
      resolve(wrap(socket, timeoutMs));
    });
  });
}

// Per serialport destroy() chiude lo stream ma non la porta: si chiude con close(), che emette 'close'.
function closingPort(port) {
  return {
    on: (event, fn) => port.on(event, fn),
    write: (b) => port.write(b),
    destroy() {
      if (!port.isOpen) return port.destroy();
      port.close((err) => {
        if (err) port.destroy();
      });
    },
  };
}

// MCTRL660 e simili: porta USB "TO PC" (adattatore FTDI) alla velocità di NovaLCT, 1 Mbit/s.
export async function connectSerial({ path, baudRate = 1048576, timeoutMs = 2000, connectTimeoutMs = 5000, SerialPort = null }) {
  // Caricato solo quando serve: chi usa il TCP non carica il modulo nativo.
  const Port = SerialPort ?? (await import('serialport')).SerialPort;
  return new Promise((resolve, reject) => {
    const port = new Port({ path, baudRate, autoOpen: false });
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      reject(new Error(`VX400 ${path}: apertura scaduta`));
    }, connectTimeoutMs);
    port.open((err) => {
      clearTimeout(timer);
      if (late) {
        if (!err) closingPort(port).destroy();
        return;
      }
      if (err) return reject(new Error(`VX400 ${path}: ${err.message}`));
      resolve(wrap(closingPort(port), timeoutMs));
    });
  });
}
