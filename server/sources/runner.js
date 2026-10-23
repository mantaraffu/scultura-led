export function createRunner({
  source, intervalMs, onReadings, onStatus = () => {}, now = () => Date.now(),
  setTimer = setTimeout, clearTimer = clearTimeout, maxBackoffMs = 10 * 60 * 1000,
}) {
  const state = { name: source.name, ok: null, failures: 0, lastSuccess: null, lastError: null };
  let timer = null;
  let stopped = true;

  async function tick() {
    let delay = intervalMs;
    try {
      const readings = await source.poll();
      Object.assign(state, { ok: true, failures: 0, lastSuccess: new Date(now()).toISOString(), lastError: null });
      onReadings(readings);
    } catch (err) {
      state.ok = false;
      state.failures += 1;
      state.lastError = err.message;
      delay = Math.min(intervalMs * 2 ** state.failures, maxBackoffMs);
    }
    onStatus({ ...state });
    if (!stopped) timer = setTimer(tick, delay);
  }

  return {
    start() {
      stopped = false;
      return tick();
    },
    stop() {
      stopped = true;
      clearTimer(timer);
    },
    status: () => ({ ...state }),
  };
}
