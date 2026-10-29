import { createServer } from 'node:http';
import { readFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { join, resolve as resolvePath } from 'node:path';
import { createStore } from './store/store.js';
import { createSource } from './sources/index.js';
import { createRunner } from './sources/runner.js';
import { createHub } from './hub.js';
import { resolveLayout } from '../shared/layout.js';
import { serveStatic } from './static.js';
import { createVx400, MODELS as VX_MODELS } from './vx400/driver.js';
import { createDisplay } from './display.js';
import { resolveSchedule, dayView, pruneDates, localParts } from './scheduler/schedule.js';
import { createManualState } from './manual.js';
import { createOpera } from './opera.js';
import { resolvePlaylist, createPlaylist } from './scheduler/playlist.js';
import { watchScenes } from './scenes-watch.js';
import { sanitizeCatalog } from './catalog.js';
import { createSupervisor, resolveSupervisorConfig } from './supervisor/supervisor.js';
import { HttpError, readBody, sendJson } from './http.js';
import { writeJsonAtomic } from './files.js';
import { resolveParams } from '../shared/params.js';
import { patterns } from '../renderer/testpatterns.js';
import { createSessions, createLimiter } from './panel/auth.js';
import { createPanelRoutes, resolvePanelConfig, sessionToken, sameOrigin } from './panel/routes.js';

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

const COMMANDS = new Set(['scene', 'params', 'softBrightness', 'softBlackout', 'testPattern', 'reload']);
const LOCAL = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const JPEG = 'data:image/jpeg;base64,';
const INTERNAL = new Set(['/api/data', '/api/status', '/api/scenes', '/api/thumbnail']);

export const isLocalAddress = (address) => LOCAL.has(address);

// Dietro un proxy o un tunnel sullo stesso Mac le richieste da internet arrivano da 127.0.0.1: queste intestazioni le tradiscono.
const PROXY_HEADERS = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip', 'cf-connecting-ip'];
export const isLocalRequest = (req) => isLocalAddress(req.socket?.remoteAddress) && !PROXY_HEADERS.some((h) => req.headers?.[h] !== undefined);

// Il renderer gira su questo computer, si dichiara con ?role=renderer e, se il browser manda Origin,
// arriva da una pagina di questo stesso server (non da un altro sito aperto nel browser).
export function isRendererRequest(req) {
  if (!isLocalRequest(req)) return false;
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.searchParams.get('role') !== 'renderer') return false;
  const origin = req.headers?.origin;
  return origin === undefined || origin === `http://${req.headers.host}`;
}

// Letture interne (dati, stato, miniatura, WebSocket in lettura): da questo computer o con la sessione del pannello.
export function canReadInternals(req, sessions) {
  return isLocalRequest(req) || sessions.check(sessionToken(req)) !== null;
}

// WebSocket in lettura: da questo computer, oppure con la sessione dalla pagina di questo server
// (il browser manda il cookie anche ai WebSocket aperti da altri siti).
export function canReadSocket(req, sessions) {
  return isLocalRequest(req) || (sameOrigin(req) && sessions.check(sessionToken(req)) !== null);
}

const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);

export function createApp({
  configDir, dataDir, rootDir = join(configDir, '..'), sourcesFile = 'sources.json',
  vx400File = 'vx400.json', vx400Options = {},
  scheduleFile = 'schedule.json', scheduleTickMs = 30000,
  playlistFile = 'playlist.json', scenesDir: scenesDirOption = null, kitDir = null,
  supervisorFile = 'supervisor.json', supervisorOptions = {},
  adminFile = 'admin.json', panelFile = 'panel.json',
  panelPushMs = 1000, port = 8080, now = () => Date.now(), log = console, sourceFactory = createSource,
}) {
  const metrics = readJson(join(configDir, 'metrics.json'));
  const entries = readJson(join(configDir, sourcesFile)).sources.filter((s) => s.enabled);
  const staleAfterMinutes = Object.fromEntries(entries.map((s) => [s.type, s.staleAfterMinutes]));

  // File di configurazione facoltativo: se manca valgono i predefiniti; se è sbagliato si avvisa
  // e si usano i predefiniti, così un errore di battitura non spegne l'opera.
  // Nome relativo a config/ oppure percorso assoluto.
  function optional(file, resolve) {
    const path = resolvePath(configDir, file);
    try {
      return { value: resolve(existsSync(path) ? readJson(path) : {}), error: null };
    } catch (err) {
      log.warn(`${file} non valido, uso i valori predefiniti: ${err.message}`);
      return { value: resolve({}), error: err.message };
    }
  }

  // Playlist e orari salvati dal pannello stanno in data/ (sopravvivono agli aggiornamenti);
  // i file di config/ sono solo i valori di partenza. Copia in data/ sbagliata: avviso e si usa config/.
  const savedPath = (name) => join(dataDir, name);
  function saved(name, file, resolve) {
    const path = savedPath(name);
    if (!existsSync(path)) return optional(file, resolve);
    try {
      return { value: resolve(readJson(path)), error: null };
    } catch (err) {
      log.warn(`data/${name} non valido, uso ${file}: ${err.message}`);
      const fallback = optional(file, resolve);
      return { value: fallback.value, error: `data/${name}: ${err.message}` };
    }
  }

  const { value: layout, error: layoutError } = optional('layout.json', resolveLayout);
  let schedule = saved('schedule.json', scheduleFile, resolveSchedule);

  // Controller dei LED: senza file o con enabled false il renderer fa da sé luminosità e blackout.
  // VX400 via rete (host, port) o MCTRL660 via USB (model "mctrl660", serial, baudRate).
  const vx400Path = join(configDir, vx400File);
  let vx400Config = { enabled: false };
  let vx400Error = null;
  try {
    if (existsSync(vx400Path)) vx400Config = readJson(vx400Path);
    const { model = 'vx400', serial, baudRate } = vx400Config;
    if (!Object.hasOwn(VX_MODELS, model)) throw new Error(`model: ${Object.keys(VX_MODELS).join(' o ')}`);
    if (serial !== undefined && (typeof serial !== 'string' || serial.trim() === '')) throw new Error('serial: percorso della porta');
    if (vx400Config.enabled === true && serial === undefined
      && (typeof vx400Config.host !== 'string' || vx400Config.host.trim() === '')) {
      throw new Error('host mancante');
    }
    if (baudRate !== undefined && (!Number.isInteger(baudRate) || baudRate < 1)) throw new Error('baudRate: intero positivo');
    if (vx400Config.enabled !== undefined && typeof vx400Config.enabled !== 'boolean') {
      throw new Error('enabled: true o false');
    }
    const p = vx400Config.port;
    if (p !== undefined && (!Number.isInteger(p) || p < 1 || p > 65535)) throw new Error('port: intero da 1 a 65535');
  } catch (err) {
    vx400Error = err.message;
    vx400Config = { enabled: false };
    log.warn(`${vx400File} non valido, VX400 spento: ${err.message}`);
  }
  let vx400 = null;

  const scenesDir = scenesDirOption ?? join(rootDir, 'scenes');
  const mounts = {
    '/renderer/': join(rootDir, 'renderer'),
    '/shared/': join(rootDir, 'shared'),
    '/scenes/': scenesDir,
    '/vendor/p5/': join(rootDir, 'node_modules', 'p5', 'lib'),
    '/panel/': join(rootDir, 'panel'),
    '/vendor/htm/': join(rootDir, 'node_modules', 'htm', 'preact'),
  };
  if (kitDir) mounts['/kit/'] = kitDir;

  mkdirSync(dataDir, { recursive: true });
  const store = createStore({ path: join(dataDir, 'store.db'), metrics, staleAfterMinutes, now });

  const sessions = createSessions({ file: join(dataDir, 'sessions.json'), now, log });
  const limiter = createLimiter({ now });
  const panelConfig = optional(panelFile, resolvePanelConfig);

  let renderer = null;
  let thumbnail = null;
  let thumbnailAt = null;
  let catalog = []; // scene come le ha caricate il renderer (nome, autore, parametri)

  function onHeartbeat(msg) {
    renderer = {
      lastHeartbeat: new Date(now()).toISOString(),
      fps: Number.isFinite(msg.fps) ? msg.fps : null,
      scene: text(msg.scene, 200),
      testPattern: text(msg.testPattern, 50),
      blackout: msg.blackout === true,
      brightness: Number.isFinite(msg.brightness) ? msg.brightness : null,
      errors: (Array.isArray(msg.errors) ? msg.errors.slice(-20) : []).map((e) => ({
        scene: text(e?.scene, 200), message: text(e?.message, 300), at: text(e?.at, 40),
      })),
      frameErrors: {
        count: Number.isFinite(msg.frameErrors?.count) ? msg.frameErrors.count : 0,
        message: text(msg.frameErrors?.message, 300),
      },
    };
    if (typeof msg.thumbnail === 'string' && msg.thumbnail.startsWith(JPEG)) {
      const buf = Buffer.from(msg.thumbnail.slice(JPEG.length), 'base64');
      if (buf.length > 0 && buf.length <= 512 * 1024) {
        thumbnail = buf;
        thumbnailAt = new Date(now()).toISOString();
      }
    }
    supervisor?.beat(msg);
  }

  function listScenes() {
    try {
      return readdirSync(scenesDir).filter((f) => f.endsWith('.js') && !f.startsWith('.') && !f.startsWith('_')).sort();
    } catch {
      return [];
    }
  }

  // Una voce per ogni file di scenes/: dal catalogo del renderer se c'è, altrimenti il solo nome del file.
  function sceneCatalog() {
    const known = new Map(catalog.map((s) => [s.file, s]));
    return listScenes().map((file) => known.get(file) ?? { file, name: file, author: null, space: 'strip', params: {}, error: null });
  }

  async function handle(req, res) {
    const send = (status, body) => sendJson(res, status, body);
    const { pathname } = new URL(req.url, 'http://localhost');
    if (await panel.handle(req, res, pathname)) return;
    if (req.method === 'GET' && INTERNAL.has(pathname) && !canReadInternals(req, sessions)) return send(401, { error: 'accesso richiesto' });
    // La pagina principale è il pannello; l'opera si apre su /renderer/ (lo fa il supervisore).
    if (req.method === 'GET' && (pathname === '/' || pathname === '/panel')) {
      res.writeHead(302, { location: '/panel/' });
      return res.end();
    }
    if (req.method === 'GET' && pathname === '/api/data') return send(200, dataView());
    if (req.method === 'GET' && pathname === '/api/status') {
      return send(200, {
        sources: statuses(), clients: hub.clients(), renderers: hub.renderers(), renderer, layoutError,
        vx400: vx400 ? vx400.status() : vx400Error ? { enabled: false, error: vx400Error } : { enabled: false }, display: display.desired(), soft: display.soft(),
        schedule: { ...opera.status(), error: schedule.error },
        playlist: { ...playlist.status(), error: playlistConfig.error },
        supervisor: supervisor ? supervisor.status() : { enabled: false, error: supervisorConfig.error },
        events: typeof log.events === 'function' ? log.events() : [],
      });
    }
    if (req.method === 'GET' && pathname === '/api/scenes') return send(200, { scenes: listScenes(), catalog: sceneCatalog() });
    if (req.method === 'GET' && pathname === '/api/thumbnail') {
      if (!thumbnail) return send(404, { error: 'nessuna miniatura' });
      res.writeHead(200, { 'content-type': 'image/jpeg', 'cache-control': 'no-store' });
      return res.end(thumbnail);
    }
    if (req.method === 'POST' && pathname === '/api/command') {
      // Fino al pannello con password (piano 4) i comandi arrivano solo da questo computer.
      if (!isLocalRequest(req)) return send(403, { error: 'solo da questo computer' });
      // Una pagina web aperta nel browser non deve poter mandare comandi.
      if (req.headers.origin !== undefined) return send(403, { error: 'solo da questo computer' });
      if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) {
        return send(415, { error: 'serve content-type application/json' });
      }
      let msg;
      try {
        msg = JSON.parse(await readBody(req));
      } catch {
        return send(400, { error: 'JSON non valido' });
      }
      if (msg?.command === 'brightness' || msg?.command === 'blackout') {
        const { value } = msg;
        if (value === undefined) return send(400, { error: 'manca il valore' });
        if (msg.command === 'brightness' && !(Number.isFinite(value) && value >= 0 && value <= 1)) {
          return send(400, { error: 'brightness: numero da 0 a 1' });
        }
        if (msg.command === 'blackout' && typeof value !== 'boolean') return send(400, { error: 'blackout: true o false' });
        // blackout = interruttore "Opera spenta"; brightness = luminosità a mano fino al prossimo cambio.
        const result = msg.command === 'blackout' ? await opera.setOff(value) : await opera.setBrightness(value);
        return send(200, { ok: true, applied: result.applied, display: display.desired(), vx400Connected: vx400?.status().connected ?? false });
      }
      if (!COMMANDS.has(msg?.command)) return send(400, { error: 'comando sconosciuto' });
      hub.command({ ...msg, type: 'command' });
      return send(200, { ok: true, renderers: hub.renderers() });
    }
    if (req.method === 'GET') {
      const file = await serveStatic(mounts, pathname);
      if (file) {
        res.writeHead(200, { 'content-type': file.type, 'cache-control': 'no-cache' });
        return res.end(file.body);
      }
      if (kitDir && pathname.startsWith('/kit/') && !existsSync(join(kitDir, 'index.html'))) {
        res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' });
        return res.end('Il kit non è ancora costruito: lancia npm run kit:build.');
      }
    }
    return send(404, { error: 'non trovato' });
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((err) => {
      // Solo il percorso: i parametri (es. il codice del renderer) non devono finire negli eventi del pannello.
      let path = '?';
      try {
        path = new URL(req.url, 'http://localhost').pathname;
      } catch { /* indirizzo illeggibile */ }
      log.warn(`Richiesta ${req.method} ${path}: ${err.message}`);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });

  // Con il supervisore acceso vale solo il Chrome avviato da lui (codice nell'indirizzo);
  // a supervisore spento (sviluppo) basta il renderer locale.
  function rendererAllowed(req) {
    if (!isRendererRequest(req)) return false;
    if (!supervisorConfig.value.enabled) return true;
    const token = new URL(req.url ?? '/', 'http://localhost').searchParams.get('token');
    return token !== null && token === supervisor?.token();
  }

  const hub = createHub({
    server,
    log,
    onHeartbeat,
    onCatalog: (scenes) => { catalog = sanitizeCatalog(scenes); },
    isRenderer: rendererAllowed,
    canRead: (req) => canReadSocket(req, sessions),
    // Pannello: /ws?role=panel dalla sua pagina (stessa origine) con una sessione valida.
    isPanel: (req) => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      if (url.searchParams.get('role') !== 'panel' || !sameOrigin(req)) return null;
      return sessions.check(sessionToken(req));
    },
    panelHello: () => ({ type: 'state', state: panelState() }),
    onPanelClose: (key) => {
      if (trialOwner !== key || hub.panelKeys().includes(key)) return;
      trialOwner = null;
      // La prova può essere già finita (scaduta, show, scena tolta): la playlist riprende solo se è ancora in corso.
      if (playlist.status().trial !== null) {
        playlist.endTrial();
        log.info('Pannello chiuso durante una prova: la playlist riprende');
      }
    },
    getSnapshot: () => ({ metrics, staleAfterMinutes, layout, display: display.soft(), scene: playlist.current(), readings: store.rows() }),
  });

  if (vx400Config.enabled === true) {
    vx400 = createVx400({
      model: vx400Config.model ?? 'vx400',
      ...(vx400Config.serial !== undefined
        ? { path: vx400Config.serial, baudRate: vx400Config.baudRate ?? 1048576 }
        : { host: vx400Config.host, port: vx400Config.port ?? 5200 }),
      log,
      now,
      onChange: () => display.vx400Changed(),
      ...vx400Options,
    });
  }
  const display = createDisplay({ vx400, broadcast: (msg) => hub.command(msg) });

  const manual = createManualState({ file: join(dataDir, 'manual.json'), now, log });
  const opera = createOpera({
    schedule: schedule.value,
    manual,
    // Spenta: la luminosità resta com'è, la riaccensione la reimposta.
    apply: (e) => display.set(e.blackout ? { blackout: true } : { brightness: e.brightness, blackout: false }),
    now,
    tickMs: scheduleTickMs,
    log,
  });

  let playlistConfig = saved('playlist.json', playlistFile, resolvePlaylist);
  const playlist = createPlaylist({ config: playlistConfig.value, listScenes, send: (msg) => hub.command(msg), now, log });
  let sceneWatcher = null;
  const supervisorConfig = optional(supervisorFile, resolveSupervisorConfig);
  let supervisor = null;

  // Tutto quello che serve alle schede del pannello (spec del pannello §5).
  function panelState() {
    return {
      generatedAt: new Date(now()).toISOString(),
      opera: opera.status(),
      today: dayView(opera.schedule(), now()),
      schedule: { config: opera.schedule(), error: schedule.error },
      playlist: { config: playlistConfig.value, status: playlist.status(), error: playlistConfig.error },
      scenes: sceneCatalog(),
      renderer,
      thumbnailAt,
      vx400: vx400 ? vx400.status() : vx400Error ? { enabled: false, error: vx400Error } : { enabled: false },
      soft: display.soft(),
      supervisor: supervisor ? supervisor.status() : { enabled: false, error: supervisorConfig.error },
      sources: statuses(),
      events: typeof log.events === 'function' ? log.events() : [],
      patterns: { app: Object.keys(patterns), vx400: vx400 !== null && VX_MODELS[vx400Config.model ?? 'vx400'].extras },
    };
  }

  // Pagine del pannello con la sessione chiusa o scaduta: chiuse (1008).
  const closeStalePanels = () => hub.closePanels((key) => !sessions.valid(key));

  let trialOwner = null; // sessione del pannello che ha avviato la prova dal vivo

  // Parametri validati sulla dichiarazione della scena, se il renderer l'ha mandata.
  function cleanParams(scene, params) {
    const entry = catalog.find((s) => s.file === scene);
    if (entry) return resolveParams(entry.params, params);
    return typeof params === 'object' && params !== null && !Array.isArray(params) ? params : {};
  }

  // Errore di dati (es. scena inesistente) → 400 con il messaggio.
  function asBadRequest(fn) {
    try {
      return fn();
    } catch (err) {
      throw new HttpError(400, err.message);
    }
  }

  const actions = {
    async operaOff() {
      const r = await opera.setOff(true);
      return { ok: true, applied: r.applied, opera: opera.status() };
    },
    async operaOn() {
      const r = await opera.setOff(false);
      return { ok: true, applied: r.applied, opera: opera.status() };
    },
    async brightness(value) {
      if (value !== null && !(Number.isFinite(value) && value >= 0 && value <= 1)) {
        throw new HttpError(400, 'luminosità: numero da 0 a 1, oppure null per tornare agli orari');
      }
      const r = await opera.setBrightness(value);
      return { ok: true, applied: r.applied, opera: opera.status() };
    },
    sceneNext() {
      playlist.next();
      return { ok: true, playlist: playlist.status() };
    },
    sceneShow(scene) {
      asBadRequest(() => playlist.show(scene));
      return { ok: true, playlist: playlist.status() };
    },
    trial(scene, params, key) {
      asBadRequest(() => playlist.trial(scene, cleanParams(scene, params)));
      trialOwner = key;
      return { ok: true, playlist: playlist.status() };
    },
    trialEnd() {
      playlist.endTrial();
      trialOwner = null;
      return { ok: true, playlist: playlist.status() };
    },
    async testPattern({ source, pattern }) {
      if (source === 'app') {
        if (pattern !== null && !(typeof pattern === 'string' && Object.hasOwn(patterns, pattern))) {
          throw new HttpError(400, `pattern sconosciuto (${Object.keys(patterns).join(', ')})`);
        }
        hub.command({ type: 'command', command: 'testPattern', name: pattern });
        return { ok: true };
      }
      if (source === 'vx400') {
        if (!vx400) throw new HttpError(400, 'VX400 non configurato');
        if (!VX_MODELS[vx400Config.model ?? 'vx400'].extras) {
          throw new HttpError(400, `${VX_MODELS[vx400Config.model].name}: pattern di prova non disponibili`);
        }
        const dark = display.desired().blackout;
        if (dark && pattern !== null) {
          throw new HttpError(400, 'opera spenta: riaccendila prima di provare i pattern del VX400');
        }
        // null: si torna alla modalità voluta (normale o spenta).
        if (pattern === null) return { ok: true, applied: await vx400.setMode(dark ? 'blackout' : 'normal') };
        if (!Number.isInteger(pattern) || pattern < 0 || pattern > 255) {
          throw new HttpError(400, 'pattern del VX400: intero da 0 a 255, oppure null');
        }
        return { ok: true, applied: await vx400.testPattern(pattern) };
      }
      throw new HttpError(400, 'source: "app" o "vx400"');
    },
    savePlaylist(raw) {
      // Il file di config/ può non avere items (tutte le scene); dal pannello arriva sempre la lista.
      if (!Array.isArray(raw.items)) throw new HttpError(400, 'playlist: serve items (lista delle voci)');
      const config = asBadRequest(() => resolvePlaylist(raw));
      config.items = config.items.map((it) => ({ ...it, params: cleanParams(it.scene, it.params) }));
      writeJsonAtomic(savedPath('playlist.json'), config);
      playlistConfig = { value: config, error: null };
      playlist.setConfig(config);
      log.info('Pannello: playlist salvata');
      return { ok: true, playlist: config };
    },
    async saveSchedule(raw) {
      if (raw.programs === undefined && raw.bands === undefined) throw new HttpError(400, 'orari: serve programs');
      const parsed = asBadRequest(() => resolveSchedule(raw));
      const next = pruneDates(parsed, localParts(now(), parsed.timezone).date);
      writeJsonAtomic(savedPath('schedule.json'), next);
      schedule = { value: next, error: null };
      await opera.setSchedule(next);
      log.info('Pannello: orari salvati');
      return { ok: true, schedule: next, opera: opera.status() };
    },
  };
  const panel = createPanelRoutes({
    adminFile: resolvePath(configDir, adminFile),
    sessions,
    limiter,
    secureCookies: panelConfig.value.secureCookies,
    actions,
    getState: panelState,
    getThumbnail: () => thumbnail,
    onSessionsChanged: closeStalePanels,
    now,
    log,
  });

  function ingest(readings) {
    const fresh = store.add(readings);
    if (fresh.length > 0) hub.broadcast({ type: 'reading', readings: fresh });
    return fresh;
  }

  // Le fonti che non si possono creare restano visibili nello stato con il loro errore.
  const runners = [];
  const broken = [];
  for (const entry of entries) {
    try {
      const source = sourceFactory(entry, { metrics, configDir, now });
      runners.push(createRunner({ source, intervalMs: entry.intervalSeconds * 1000, onReadings: ingest, log, now }));
    } catch (err) {
      log.warn(`Fonte ${entry.type} non avviata: ${err.message}`);
      broken.push({ name: entry.type, ok: false, failures: 0, lastSuccess: null, lastError: err.message });
    }
  }

  const statuses = () => [...runners.map((r) => r.status()), ...broken];

  function dataView() {
    const out = {};
    for (const name of store.list()) {
      const { history, ...rest } = store.get(name);
      out[name] = rest;
    }
    return { generatedAt: new Date(now()).toISOString(), metrics: out, sources: statuses() };
  }

  let stopping = false;
  let panelTimer = null;
  let starting = null; // avvio in corso: stop() lo aspetta prima di chiudere

  async function start() {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, () => {
        server.off('error', reject);
        resolve();
      });
    });
    // Prima del VX400: un riavvio alle 03:00 non deve riaccendere l'opera nemmeno per un attimo.
    await opera.applyNow();
    opera.start();
    vx400?.start();
    playlist.start();
    // Una scena aggiunta o modificata si vede subito: la playlist rilegge la lista, il renderer ricarica.
    sceneWatcher = watchScenes({
      dir: scenesDir,
      onChange: () => {
        playlist.refresh();
        hub.command({ type: 'command', command: 'reload' });
      },
      log,
    });
    // Le fonti partono senza aspettare il primo giro: senza rete l'opera non deve restare nera.
    for (const r of runners) {
      Promise.resolve(r.start()).catch((err) => log.warn(`Fonte ${r.status().name}: ${err.message}`));
    }
    const actual = server.address().port;
    // Chrome si avvia per ultimo, quando la pagina del renderer è già servita; non se è arrivato uno stop.
    if (supervisorConfig.value.enabled && !stopping) {
      const { kiosk, debugPort, reboot, chrome } = supervisorConfig.value;
      supervisor = createSupervisor({
        url: `http://127.0.0.1:${actual}/renderer/`,
        profileDir: join(dataDir, 'chrome-profile'),
        stateFile: join(dataDir, 'supervisor.json'),
        debugPort, kiosk, reboot, binary: chrome,
        timezone: schedule.value.timezone,
        restartChromeAt: schedule.value.restartChromeAt,
        now, log,
        ...supervisorOptions,
      });
      await supervisor.start();
    }
    // Stato in diretta per le pagine del pannello aperte.
    panelTimer = setInterval(() => {
      if (hub.panels() === 0) return;
      try {
        closeStalePanels();
        if (hub.panels() === 0) return;
        hub.toPanels({ type: 'state', state: panelState() });
      } catch (err) {
        log.warn(`Stato del pannello non inviato: ${err.message}`);
      }
    }, panelPushMs);
    log.info(`Server in ascolto sulla porta ${actual}`);
    return { port: actual };
  }

  return {
    store,
    hub,
    ingest,
    start() {
      starting = start();
      return starting;
    },
    async stop() {
      stopping = true;
      await starting?.catch(() => {});
      await supervisor?.stop();
      clearInterval(panelTimer);
      opera.stop();
      playlist.stop();
      sceneWatcher?.close();
      vx400?.stop();
      runners.forEach((r) => r.stop());
      await hub.close();
      await new Promise((resolve) => server.close(resolve));
      store.close();
    },
  };
}
