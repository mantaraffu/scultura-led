import { connectVx400 } from './client.js';
import { commands, levelOf } from './protocol.js';

// Tiene il VX400 allineato allo stato voluto: lo riapplica per intero a ogni connessione (il controller
// non permette di rileggerlo), lo controlla con un ping e si riconnette con attesa crescente.
export function createVx400({
  host, port = 5200, timeoutMs = 2000, pingMs = 30000, retryMs = 1000, maxRetryMs = 60000, reapplyEvery = 10,
  connect = connectVx400, now = () => Date.now(), log = console, onChange = () => {},
}) {
  const desired = { brightness: 1, mode: 'normal' };
  const state = { connected: false, model: null, lastAck: null, lastError: null, failures: 0, inputStatus: null };
  let conn = null;
  let stopped = true;
  let generation = 0;
  let wait = retryMs;
  let retryTimer = null;
  let pingTimer = null;
  let pings = 0;

  function ok() {
    state.lastAck = new Date(now()).toISOString();
    state.lastError = null;
    state.failures = 0;
  }

  function fail(err) {
    state.lastError = err.message;
    state.failures++;
    // I messaggi di client.js iniziano già con "VX400".
    log.warn(err.message.startsWith('VX400') ? err.message : `VX400: ${err.message}`);
  }

  function setConnected(value) {
    if (state.connected === value) return;
    state.connected = value;
    try {
      onChange(value);
    } catch (err) {
      log.warn(`VX400: onChange ha fallito: ${err.message}`);
    }
  }

  function schedule() {
    if (stopped || retryTimer) return;
    const delay = wait;
    wait = Math.min(wait * 2, maxRetryMs);
    retryTimer = setTimeout(() => {
      retryTimer = null;
      open();
    }, delay);
  }

  // La connessione c non serve più: si registra la causa e si passa ai tentativi di riconnessione.
  function lost(c, err) {
    if (conn !== c) return;
    conn = null;
    clearInterval(pingTimer);
    pingTimer = null;
    fail(err);
    c.close();
    schedule();
    setConnected(false);
  }

  // Riscrive tutto lo stato voluto; se cambia mentre lo si scrive, si ripete.
  async function reapply(c) {
    let sent;
    do {
      sent = { ...desired };
      await c.request(commands.brightness(levelOf(sent.brightness)));
      await c.request(commands.display(sent.mode));
    } while (sent.brightness !== desired.brightness || sent.mode !== desired.mode);
  }

  async function open() {
    if (stopped) return;
    const gen = generation;
    let c;
    try {
      c = await connect({ host, port, timeoutMs });
    } catch (err) {
      fail(err);
      schedule();
      return;
    }
    if (stopped || gen !== generation) {
      c.close();
      return;
    }
    conn = c;
    c.onClose((err) => lost(c, err));
    try {
      const model = await c.request(commands.ping());
      await reapply(c);
      state.model = model.toString('hex');
    } catch (err) {
      lost(c, err);
      return;
    }
    if (conn !== c) return;
    ok();
    wait = retryMs;
    pings = 0;
    pingTimer = setInterval(ping, pingMs);
    setConnected(true);
  }

  async function ping() {
    const c = conn;
    if (!c) return;
    try {
      await c.request(commands.ping());
      // Ogni reapplyEvery ping si riscrive tutto: corregge modifiche dal pannello frontale o da NovaLCT.
      if (++pings % reapplyEvery === 0) await reapply(c);
      ok();
    } catch (err) {
      lost(c, err);
    }
  }

  // Manda un comando se connesso; senza connessione lo stato voluto verrà applicato alla prossima.
  async function send(body) {
    const c = conn;
    if (!c || !state.connected) return false;
    try {
      await c.request(body);
      ok();
      return true;
    } catch (err) {
      // Anche un ack di errore: un controller che rifiuta non è allineato, si riconnette e riapplica tutto.
      lost(c, err);
      return false;
    }
  }

  return {
    start() {
      if (!stopped) return;
      stopped = false;
      generation++;
      wait = retryMs;
      open();
    },
    stop() {
      stopped = true;
      generation++;
      clearTimeout(retryTimer);
      retryTimer = null;
      clearInterval(pingTimer);
      pingTimer = null;
      const c = conn;
      conn = null;
      c?.close();
      setConnected(false);
    },
    async setBrightness(fraction) {
      if (!Number.isFinite(fraction)) throw new RangeError('luminosità: numero da 0 a 1');
      const body = commands.brightness(levelOf(fraction));
      desired.brightness = Math.min(1, Math.max(0, fraction));
      return send(body);
    },
    async setMode(mode) {
      const body = commands.display(mode);
      desired.mode = mode;
      return send(body);
    },
    // Pattern e preset non entrano nello stato voluto: alla riconnessione torna la modalità voluta.
    testPattern: async (t) => send(commands.testPattern(t)),
    loadPreset: async (n) => send(commands.preset(n)),
    async readInputStatus() {
      const c = conn;
      if (!c || !state.connected) throw new Error('VX400 non connesso');
      const data = await c.request(commands.inputStatus());
      state.inputStatus = data.toString('hex');
      return state.inputStatus;
    },
    status: () => ({ enabled: true, host, port, ...state, desired: { ...desired } }),
  };
}
