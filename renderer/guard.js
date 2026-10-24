// Fps sotto soglia per windowMs (dopo graceMs dall'avvio della scena) → la scena va saltata.
export function createGuard({ minFps = 30, windowMs = 10000, graceMs = 2000 } = {}) {
  let start = null;
  let lowSince = null;
  return {
    reset() {
      start = null;
      lowSince = null;
    },
    sample(t, fps) {
      start ??= t;
      if (t - start < graceMs) return false;
      if (fps >= minFps) {
        lowSince = null;
        return false;
      }
      lowSince ??= t;
      return t - lowSince >= windowMs;
    },
  };
}

// Ordine delle scene e scene rotte, escluse finché non vengono scelte di nuovo o la lista cambia.
export function createRotation(initial = []) {
  let list = [...initial];
  let index = -1;
  const broken = new Set();
  return {
    setList(files) {
      const cur = index >= 0 ? list[index] : null;
      list = [...files];
      index = list.indexOf(cur);
      for (const f of broken) if (!list.includes(f)) broken.delete(f);
    },
    current: () => (index >= 0 ? list[index] : null),
    select(file) {
      const i = list.indexOf(file);
      if (i < 0) return false;
      index = i;
      broken.delete(file);
      return true;
    },
    markBroken(file) {
      broken.add(file);
    },
    isBroken: (file) => broken.has(file),
    next() {
      for (let k = 1; k <= list.length; k++) {
        const i = (index + k) % list.length;
        if (!broken.has(list[i])) {
          index = i;
          return list[i];
        }
      }
      return null;
    },
  };
}
