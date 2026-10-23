const errorText = (err) => (err instanceof Error ? err.message : String(err));

export function createRunner({
  source, intervalMs, onReadings, onStatus = () => {}, log = { warn() {} }, now = () => Date.now(),
  setTimer = setTimeout, clearTimer = clearTimeout, maxBackoffMs = 10 * 60 * 1000,
}) {
  const state = { name: source.name, ok: null, failures: 0, lastSuccess: null, lastError: null };
  let timer = null;
  let stopped = true;
  let generation = 0; // distingue i cicli: un tick vecchio non riprogramma dopo stop+start
  let first = null;

  // Un errore del consumatore o di onStatus non è un guasto della fonte e non deve fermare il ciclo.
  const guard = (what, fn) => {
    try {
      Promise.resolve(fn()).catch((err) => log.warn(`${source.name}: ${what}: ${errorText(err)}`));
    } catch (err) {
      log.warn(`${source.name}: ${what}: ${errorText(err)}`);
    }
  };

  async function tick(gen) {
    let delay = intervalMs;
    try {
      let readings;
      try {
        readings = await source.poll();
        Object.assign(state, { ok: true, failures: 0, lastSuccess: new Date(now()).toISOString(), lastError: null });
      } catch (err) {
        state.ok = false;
        state.failures += 1;
        state.lastError = errorText(err);
        delay = Math.min(intervalMs * 2 ** state.failures, maxBackoffMs);
      }
      if (readings !== undefined) guard('onReadings', () => onReadings(readings));
      guard('onStatus', () => onStatus({ ...state }));
    } finally {
      if (!stopped && gen === generation) timer = setTimer(() => tick(gen), delay);
    }
  }

  return {
    start() {
      if (!stopped) return first;
      stopped = false;
      generation += 1;
      first = tick(generation);
      return first;
    },
    stop() {
      stopped = true;
      clearTimer(timer);
    },
    status: () => ({ ...state }),
  };
}
