const MIN = 60 * 1000;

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
      return { scene: it.scene, minutes, params };
    }),
  };
}

// Fa girare le scene. A ogni cambio manda un comando scene esplicito: riabilita anche le scene
// che il renderer aveva escluso per un errore passeggero.
export function createPlaylist({
  config, listScenes, send, now = () => Date.now(), setTimer = setTimeout, clearTimer = clearTimeout, log = { warn() {} },
}) {
  let current = null; // { scene, minutes, params, index, startedAt, endsAt }
  let timer = null;
  let running = false;

  // Voci che si possono suonare adesso; senza voci, tutte le scene in ordine alfabetico.
  function entries() {
    let available;
    try {
      available = [...listScenes()].sort();
    } catch (err) {
      log.warn(`Playlist: elenco scene non leggibile (${err.message})`);
      return [];
    }
    if (config.items.length === 0) return available.map((scene) => ({ scene, minutes: config.defaultMinutes, params: {} }));
    return config.items.filter((it) => available.includes(it.scene));
  }

  function arm(ms) {
    clearTimer(timer);
    timer = setTimer(() => {
      timer = null;
      advance();
    }, ms);
  }

  function play(list, index) {
    const item = list[index];
    const same = current?.scene === item.scene && JSON.stringify(current.params) === JSON.stringify(item.params);
    const t = now();
    current = { ...item, index, startedAt: t, endsAt: t + item.minutes * MIN };
    // Con una sola voce non si ricarica la stessa scena a ogni giro.
    if (!(same && list.length === 1)) {
      try {
        send({ type: 'command', command: 'scene', name: item.scene, params: item.params });
      } catch (err) {
        log.warn(`Playlist: comando scena non inviato (${err.message})`);
      }
    }
    arm(item.minutes * MIN);
  }

  function advance() {
    if (!running) return;
    const list = entries();
    if (list.length === 0) {
      if (current) log.warn('Playlist: nessuna scena disponibile');
      current = null;
      arm(MIN);
      return;
    }
    play(list, current ? (current.index + 1) % list.length : 0);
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
      current = null;
    },
    // I file di scenes/ sono cambiati: se la scena corrente non c'è più si passa subito alla successiva.
    refresh() {
      if (!running) return;
      const list = entries();
      if (current) {
        const i = list.findIndex((it) => it.scene === current.scene);
        if (i >= 0) {
          current.index = i;
          return;
        }
      }
      if (list.length === 0) {
        current = null;
        arm(MIN);
        return;
      }
      play(list, current ? current.index % list.length : 0);
    },
    current: () => (current ? { name: current.scene, params: current.params } : null),
    status: () => ({
      scene: current?.scene ?? null,
      index: current?.index ?? null,
      startedAt: current ? new Date(current.startedAt).toISOString() : null,
      endsAt: current ? new Date(current.endsAt).toISOString() : null,
      available: entries().length,
    }),
  };
}
