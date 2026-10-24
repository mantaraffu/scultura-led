import { createServer } from 'node:net';
import { createParser, encodeResponse } from './protocol.js';

const REG_MODEL = 0x00000002;
const REG_BRIGHTNESS = 0x02000001;
const REG_DISPLAY = 0x13000004;
const REG_PRESET = 0x13510100;
const MODEL_VX400 = [0x11, 0x62];
const MODES = { 3: 'normal', 4: 'freeze', 5: 'blackout' };

// Finto VX400 per test e sviluppo: risponde come il controller, ricorda lo stato e simula guasti.
export function createFakeVx400({ port = 0, host = '127.0.0.1' } = {}) {
  const state = { brightness: null, mode: null, testPattern: null, preset: null };
  const requests = [];
  const sockets = new Set();
  const behavior = { silent: false, ack: 0, delayMs: 0 };
  const timers = new Set();

  function apply(req) {
    if (req.code !== 1 || behavior.ack !== 0) return;
    if (req.register === REG_BRIGHTNESS) state.brightness = req.data[0];
    else if (req.register === REG_PRESET) state.preset = req.data[0];
    else if (req.register === REG_DISPLAY) {
      if (req.data[0] === 0x06) {
        state.testPattern = req.data[1];
      } else if (Object.hasOwn(MODES, req.data[0])) {
        state.mode = MODES[req.data[0]];
        state.testPattern = null;
      }
    }
  }

  function readData(req) {
    if (req.register === REG_MODEL) return MODEL_VX400.slice(0, req.length);
    return new Array(req.length).fill(0);
  }

  const server = createServer((socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    const push = createParser({ requests: true });
    socket.on('data', (chunk) => {
      for (const req of push(chunk)) {
        requests.push({ ...req, at: Date.now() });
        if (behavior.silent) continue;
        apply(req);
        const reply = encodeResponse(req.header, { ack: behavior.ack, data: req.code === 0 ? readData(req) : [] });
        if (behavior.delayMs > 0) {
          const t = setTimeout(() => {
            timers.delete(t);
            if (socket.writable) socket.write(reply);
          }, behavior.delayMs);
          timers.add(t);
        } else socket.write(reply);
      }
    });
  });

  function dropConnections() {
    for (const t of timers) clearTimeout(t);
    timers.clear();
    for (const s of sockets) s.destroy();
  }

  return {
    state,
    requests,
    set(next) {
      Object.assign(behavior, next);
    },
    dropConnections,
    connections: () => sockets.size,
    async listen() {
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, host, resolve);
      });
      return server.address().port;
    },
    async close() {
      dropConnections();
      if (server.listening) await new Promise((resolve) => server.close(resolve));
    },
  };
}
