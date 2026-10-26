// Stato come lo manda il server (GET /api/panel/state) e API finta per i test del pannello.
function merge(a, b) {
  if (b === undefined) return a;
  const plain = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
  if (!plain(a) || !plain(b)) return b;
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = merge(a[k], v);
  return out;
}

// Lunedì 26/10/2026, 11:00 ora di Roma (10:00 UTC).
export function makeState(override = {}) {
  const base = {
    generatedAt: '2026-10-26T10:00:00.000Z',
    opera: {
      on: true, brightness: 1, origin: 'program', program: 'Normale', from: '07:00',
      until: '2026-10-26T16:31:00.000Z', next: { program: 'Normale', brightness: 0.4, blackout: false },
      manual: { off: null, brightness: null }, since: '2026-10-26T06:00:00.000Z',
    },
    today: {
      date: '2026-10-26', program: 'Normale',
      changes: [
        { from: '07:00', brightness: 1, at: '2026-10-26T06:00:00.000Z' },
        { from: 'sunset', brightness: 0.4, at: '2026-10-26T16:31:00.000Z' },
        { from: '23:00', brightness: 0.25, at: '2026-10-26T22:00:00.000Z' },
      ],
      sunrise: '2026-10-26T05:50:00.000Z', sunset: '2026-10-26T16:31:00.000Z',
    },
    schedule: {
      config: {
        timezone: 'Europe/Rome', latitude: 40.7259, longitude: 8.5557,
        programs: {
          Normale: [{ from: '07:00', brightness: 1 }, { from: 'sunset', brightness: 0.4 }, { from: '23:00', brightness: 0.25 }],
          Evento: [{ from: '07:00', brightness: 1 }],
        },
        default: 'Normale', weekdays: {}, dates: {}, restartChromeAt: '04:00',
      },
      error: null,
    },
    playlist: {
      config: {
        defaultMinutes: 5,
        items: [
          { scene: 'barre.js', minutes: 5, params: { pulse: 0.3 }, enabled: true },
          { scene: 'orbita.js', minutes: 3, params: {}, enabled: true },
        ],
      },
      status: {
        scene: 'barre.js', params: { pulse: 0.3 }, index: 0, startedAt: '2026-10-26T09:58:00.000Z',
        endsAt: '2026-10-26T10:03:00.000Z', available: 2, shown: false, trial: null,
      },
      error: null,
    },
    scenes: [
      {
        file: 'barre.js', name: 'Barre dei sensori', author: 'scultura-led', space: 'strip', error: null,
        params: { pulse: { type: 'number', label: 'Pulsazione', min: 0, max: 1, step: 0.1, unit: null, default: 0.3 } },
      },
      {
        file: 'orbita.js', name: 'Orbita', author: 'scultura-led', space: 'panorama', error: null,
        params: { speed: { type: 'number', label: 'Velocità', min: 0.1, max: 3, step: null, unit: '×', default: 1 } },
      },
    ],
    renderer: {
      lastHeartbeat: '2026-10-26T09:59:59.000Z', fps: 60, scene: 'barre.js', testPattern: null,
      blackout: false, brightness: 1, errors: [], frameErrors: { count: 0, message: null },
    },
    thumbnailAt: '2026-10-26T09:59:58.000Z',
    vx400: {
      enabled: true, host: '192.168.1.50', port: 5200, connected: true, model: '0a0b',
      lastAck: '2026-10-26T09:59:50.000Z', lastError: null, failures: 0, inputStatus: null,
      desired: { brightness: 1, mode: 'normal' },
    },
    soft: { softBrightness: 1, softBlackout: false },
    supervisor: {
      enabled: true, running: true, pid: 123, startedAt: '2026-10-26T04:00:00.000Z',
      lastHealthy: '2026-10-26T09:59:59.000Z', restartsRecent: 0, lastReboot: null, lastAction: null,
    },
    sources: [{ name: 'widata', ok: true, failures: 0, lastSuccess: '2026-10-26T09:55:00.000Z', lastError: null }],
    events: [
      { at: '2026-10-26T06:00:00.000Z', level: 'info', message: 'Opera: luminosità 100% (orari)' },
      { at: '2026-10-26T08:00:00.000Z', level: 'warn', message: 'VX400: risposta in ritardo' },
      { at: '2026-10-26T09:00:00.000Z', level: 'error', message: 'Chrome non avviato' },
    ],
    patterns: { app: ['columns', 'panels', 'gradient', 'white'], vx400: true },
  };
  return merge(base, override);
}

const NAMES = [
  'auth', 'login', 'logout', 'changePassword', 'state', 'operaOff', 'operaOn', 'brightness', 'sceneNext',
  'sceneShow', 'trial', 'trialEnd', 'testPattern', 'savePlaylist', 'saveSchedule',
];

export function fakeApi(overrides = {}) {
  const api = { calls: [] };
  for (const name of NAMES) {
    api[name] = async (...args) => {
      api.calls.push([name, ...args]);
      return overrides[name] ? overrides[name](...args) : { ok: true };
    };
  }
  return api;
}
