import { connectVx400, connectSerial } from './client.js';
import { commands, levelOf } from './protocol.js';

// Cosa sa fare ciascun controller. L'MCTRL660 è una scheda d'invio: solo luminosità, niente modalità,
// pattern, preset o stato degli ingressi. Il blackout lì è luminosità 0 (e il renderer manda comunque nero).
export const MODELS = {
  vx400: { name: 'VX400', modes: true, extras: true },
  mctrl660: { name: 'MCTRL660', modes: false, extras: false },
};

// Tiene il controller (VX400 via rete, MCTRL660 via USB) allineato allo stato voluto: lo riapplica per intero a ogni connessione (il controller
// non permette di rileggerlo), lo controlla con un ping e si riconnette con attesa crescente.
export function createVx400({
  model = 'vx400', host = null, port = 5200, path = null, baudRate = 1048576, timeoutMs = 2000, pingMs = 30000, retryMs = 1000, maxRetryMs = 60000, reapplyEvery = 10,
  connect = path ? connectSerial : connectVx400, now = () => Date.now(), log = console, onChange = () => {},
}) {
  const caps = MODELS[model];
  if (!caps) throw new RangeError(`modello ${model} sconosciuto (${Object.keys(MODELS).join(', ')})`);
  const desired = { brightness: 1, mode: 'normal' };
  // Senza modalità il blackout si fa con la luminosità.
  const level = () => levelOf(!caps.modes && desired.mode === 'blackout' ? 0 : desired.brightness);
  const unsupported = (what) => new Error(`${caps.name}: ${what} non disponibile su questo controller`);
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
      await c.request(commands.brightness(level()));
      if (caps.modes) await c.request(commands.display(sent.mode));
    } while (sent.brightness !== desired.brightness || sent.mode !== desired.mode);
  }

  async function open() {
    if (stopped) return;
    const gen = generation;
    let c;
    try {
      c = await connect(path ? { path, baudRate, timeoutMs } : { host, port, timeoutMs });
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
      desired.brightness = Math.min(1, Math.max(0, fraction));
      return send(commands.brightness(level()));
    },
    async setMode(mode) {
      const body = commands.display(mode);
      if (!caps.modes && mode === 'freeze') throw unsupported('freeze');
      desired.mode = mode;
      return send(caps.modes ? body : commands.brightness(level()));
    },
    // Pattern e preset non entrano nello stato voluto: alla riconnessione torna la modalità voluta.
    async testPattern(t) {
      if (!caps.extras) throw unsupported('pattern di prova');
      return send(commands.testPattern(t));
    },
    async loadPreset(n) {
      if (!caps.extras) throw unsupported('preset');
      return send(commands.preset(n));
    },
    async readInputStatus() {
      if (!caps.extras) throw unsupported('stato degli ingressi');
      const c = conn;
      if (!c || !state.connected) throw new Error('VX400 non connesso');
      const data = await c.request(commands.inputStatus());
      state.inputStatus = data.toString('hex');
      return state.inputStatus;
    },
    status: () => ({
      enabled: true, controller: caps.name, ...(path ? { path, baudRate } : { host, port }), ...state, desired: { ...desired },
    }),
  };
}
