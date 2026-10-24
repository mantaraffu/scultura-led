import { createConnection } from 'node:net';
import { encode, createParser } from './protocol.js';

// Una connessione al VX400: una richiesta alla volta, risposta attesa entro timeoutMs.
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
