// Finta istanza p5 per i test: registra le chiamate di disegno, non disegna nulla.
export function fakeP5(width = 512, height = 896) {
  const state = {
    width, height, calls: [], created: [], removed: false, fps: 60, mode: undefined,
    WEBGL: 'webgl', HSB: 'hsb', RGB: 'rgb', CENTER: 'center',
    frameRate() { return state.fps; },
    createGraphics(w, h, mode) {
      const g = fakeP5(w, h);
      g.mode = mode;
      state.created.push(g);
      return g;
    },
    remove() { state.removed = true; },
    callsOf(name) { return state.calls.filter((c) => c.name === name).map((c) => c.args); },
  };
  return new Proxy(state, {
    get(target, prop) {
      if (prop in target) return target[prop];
      if (typeof prop === 'symbol' || prop === 'then') return undefined; // non sembrare una Promise
      return (...args) => { target.calls.push({ name: prop, args }); };
    },
    set(target, prop, value) {
      target[prop] = value;
      return true;
    },
  });
}
