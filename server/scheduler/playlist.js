const MIN = 60 * 1000;
export const TRIAL_MS = 5 * MIN;

export function resolvePlaylist(raw = {}) {
  const defaultMinutes = raw.defaultMinutes ?? 5;
  if (!Number.isFinite(defaultMinutes) || defaultMinutes <= 0) throw new Error('playlist: defaultMinutes deve essere maggiore di 0');
  const items = raw.items ?? [];
  if (!Array.isArray(items)) throw new Error('playlist: items deve essere una lista');
  return {
    defaultMinutes,
    items: items.map((it, i) => {
      const where = `playlist: voce ${i + 1}`;
      if (typeof it?.scene !== 'string' || !it.scene.endsWith('.js')) throw new Error(`${where}: scene deve essere il nome di un file .js`);
      const minutes = it.minutes ?? defaultMinutes;
      if (!Number.isFinite(minutes) || minutes <= 0) throw new Error(`${where}: minutes deve essere maggiore di 0`);
      const params = it.params ?? {};
      if (typeof params !== 'object' || params === null || Array.isArray(params)) throw new Error(`${where}: params deve essere un oggetto`);
      const enabled = it.enabled ?? true;
      if (typeof enabled !== 'boolean') throw new Error(`${where}: enabled deve essere true o false`);
      return { scene: it.scene, minutes, params, enabled };
    }),
  };
}

const iso = (ms) => new Date(ms).toISOString();

// Fa girare le scene. A ogni cambio manda un comando scene esplicito: riabilita anche le scene
// che il renderer aveva escluso per un errore passeggero.
export function createPlaylist({
  config, listScenes, send, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout,
  log = { warn() {} }, trialMs = TRIAL_MS,
}) {
  let cfg = config;
  let current = null; // { scene, minutes, params, index, startedAt, endsAt, shown }
  let timer = null;
  let running = false;
  let trial = null; // { scene, params, touchedAt }
  let trialTimer = null;

  function available() {
    try {
      return [...listScenes()].sort();
    } catch (err) {
      log.warn(`Playlist: elenco scene non leggibile (${err.message})`);
      return [];
    }
  }

  // Voci che si possono suonare adesso; senza voci, tutte le scene in ordine alfabetico.
  function entries() {
    const files = available();
    if (cfg.items.length === 0) return files.map((scene) => ({ scene, minutes: cfg.defaultMinutes, params: {}, enabled: true }));
    return cfg.items.filter((it) => it.enabled && files.includes(it.scene));
  }

  function emit(msg) {
    try {
      send(msg);
    } catch (err) {
      log.warn(`Playlist: comando non inviato (${err.message})`);
    }
  }

  function arm(ms) {
    clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      advance();
    }, ms);
  }

  function play(list, index, { force = false } = {}) {
    const item = list[index];
    const same = current?.scene === item.scene && JSON.stringify(current.params) === JSON.stringify(item.params);
    const t = now();
    current = { scene: item.scene, minutes: item.minutes, params: item.params, index, startedAt: t, endsAt: t + item.minutes * MIN, shown: false };
    // Con una sola voce non si ricarica la stessa scena a ogni giro.
    if (force || !(same && list.length === 1)) emit({ type: 'command', command: 'scene', name: item.scene, params: item.params });
    arm(item.minutes * MIN);
  }

  function idle() {
    current = null;
    arm(MIN);
  }

  function advance() {
    if (!running || trial) return;
    const list = entries();
    if (list.length === 0) {
      if (current) log.warn('Playlist: nessuna scena disponibile');
      idle();
      return;
    }
    play(list, current ? (current.index + 1) % list.length : 0);
  }

  // Fine della prova: si ripete la voce in corso prima della prova.
  function endTrial() {
    if (!trial) return false;
    trial = null;
    clearTimer(trialTimer);
    trialTimer = null;
    if (!running) return true;
    const list = entries();
    if (list.length === 0) idle();
    else play(list, current && current.index >= 0 ? current.index % list.length : 0, { force: true });
    return true;
  }

  function requireScene(scene) {
    if (typeof scene !== 'string' || !available().includes(scene)) throw new Error(`scena non trovata: ${scene}`);
  }

  return {
    start() {
      if (running) return;
      running = true;
      advance();
    },
    stop() {
      running = false;
      clearTimer(timer);
      timer = null;
      clearTimer(trialTimer);
      trialTimer = null;
      trial = null;
      current = null;
    },
    next() {
      advance();
    },
    // Mostra una scena per la durata della sua voce, poi si riprende dalla voce dopo quella in corso.
    show(scene) {
      requireScene(scene);
      if (trial) {
        trial = null;
        clearTimer(trialTimer);
        trialTimer = null;
      }
      const item = cfg.items.find((it) => it.scene === scene);
      const minutes = item?.minutes ?? cfg.defaultMinutes;
      const params = item?.params ?? {};
      const t = now();
      current = { scene, minutes, params, index: current ? current.index : -1, startedAt: t, endsAt: t + minutes * MIN, shown: true };
      emit({ type: 'command', command: 'scene', name: scene, params });
      if (running) arm(minutes * MIN);
    },
    // Prova dal vivo: playlist in pausa; scade dopo trialMs senza modifiche.
    trial(scene, params) {
      requireScene(scene);
      const first = trial === null || trial.scene !== scene;
      trial = { scene, params, touchedAt: now() };
      clearTimer(timer);
      timer = null;
      if (first) emit({ type: 'command', command: 'scene', name: scene, params });
      else emit({ type: 'command', command: 'params', params });
      clearTimer(trialTimer);
      trialTimer = setTimer(() => {
        trialTimer = null;
        endTrial();
      }, trialMs);
    },
    endTrial,
    // Nuova playlist salvata: la voce in corso resta se c'è ancora; con parametri nuovi si rimanda.
    // Una scena scelta a mano e ancora disponibile non si interrompe.
    setConfig(next) {
      cfg = next;
      if (!running || trial) return;
      if (current?.shown && available().includes(current.scene)) return;
      const list = entries();
      if (list.length === 0) {
        idle();
        return;
      }
      if (current && !current.shown) {
        const i = list.findIndex((it) => it.scene === current.scene);
        if (i >= 0) {
          if (JSON.stringify(list[i].params) === JSON.stringify(current.params)) {
            current.index = i;
            return;
          }
          play(list, i, { force: true });
          return;
        }
      }
      play(list, current ? Math.max(current.index, 0) % list.length : 0);
    },
    // I file di scenes/ sono cambiati: se la scena corrente non c'è più si passa subito alla successiva.
    refresh() {
      if (!running) return;
      if (trial && !available().includes(trial.scene)) endTrial();
      if (trial) return;
      const list = entries();
      if (current && !current.shown) {
        const i = list.findIndex((it) => it.scene === current.scene);
        if (i >= 0) {
          current.index = i;
          return;
        }
      }
      if (current?.shown && available().includes(current.scene)) return;
      if (list.length === 0) {
        idle();
        return;
      }
      play(list, current ? Math.max(current.index, 0) % list.length : 0);
    },
    current: () => (trial ? { name: trial.scene, params: trial.params } : current ? { name: current.scene, params: current.params } : null),
    status: () => ({
      scene: current?.scene ?? null,
      params: current?.params ?? null,
      index: current?.index ?? null,
      startedAt: current ? iso(current.startedAt) : null,
      endsAt: current ? iso(current.endsAt) : null,
      available: entries().length,
      shown: current?.shown ?? false,
      trial: trial ? { scene: trial.scene, params: trial.params, endsAt: iso(trial.touchedAt + trialMs) } : null,
    }),
  };
}
