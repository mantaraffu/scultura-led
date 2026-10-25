import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { spawn } from 'node:child_process';
import { createWatchdog } from './watchdog.js';
import { CHROME, chromeArgs, launchChrome, stopChrome, killProfile, markCleanExit } from './chrome.js';
import { reloadPage } from './cdp.js';
import { localParts, clockMinutes } from '../scheduler/schedule.js';

const NIGHTLY_WINDOW_MIN = 5;
const CRASH_WAIT_MS = 2000;
const CRASH_WAIT_MAX_MS = 60000;

export function resolveSupervisorConfig(raw = {}) {
  const c = { enabled: false, kiosk: true, debugPort: 9222, reboot: true, chrome: CHROME, ...raw };
  for (const key of ['enabled', 'kiosk', 'reboot']) {
    if (typeof c[key] !== 'boolean') throw new Error(`supervisore: ${key} deve essere true o false`);
  }
  if (!Number.isInteger(c.debugPort) || c.debugPort < 1024 || c.debugPort > 65535) {
    throw new Error('supervisore: debugPort deve essere un intero da 1024 a 65535');
  }
  if (typeof c.chrome !== 'string' || c.chrome === '') throw new Error('supervisore: chrome deve essere il percorso di Chrome');
  return { enabled: c.enabled, kiosk: c.kiosk, debugPort: c.debugPort, reboot: c.reboot, chrome: c.chrome };
}

// Riavvio del Mac: serve la regola sudoers creata da ops/setup-macos.sh (solo "shutdown -r now", senza password).
function rebootMac() {
  return new Promise((resolve, reject) => {
    const child = spawn('sudo', ['-n', '/sbin/shutdown', '-r', 'now'], { stdio: 'ignore' });
    child.on('error', reject);
    child.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`shutdown è uscito con codice ${code}`))));
  });
}

function readLastReboot(file) {
  try {
    const { lastReboot } = JSON.parse(readFileSync(file, 'utf8'));
    return Number.isFinite(lastReboot) ? lastReboot : null;
  } catch {
    return null;
  }
}

const iso = (ms) => (ms === null ? null : new Date(ms).toISOString());

// Indirizzo del renderer con il codice dell'avvio: il server accetta heartbeat e comandi solo da quel Chrome.
function withToken(url, token) {
  const u = new URL(url);
  u.searchParams.set('token', token);
  return u.toString();
}

// Avvia Chrome sulla pagina del renderer, lo sorveglia con il watchdog ed esegue le sue decisioni.
export function createSupervisor({
  url, profileDir, stateFile, debugPort = 9222, kiosk = true, binary = CHROME, reboot = true,
  timezone = 'Europe/Rome', restartChromeAt = '04:00', tickMs = 1000,
  launch = launchChrome, close = stopChrome, killOrphans = killProfile, cleanExit = markCleanExit,
  reload = () => reloadPage({ port: debugPort }), restartMac = rebootMac,
  now = () => Date.now(), log = console, watchdog: watchdogOptions = {},
  setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  const watchdog = createWatchdog({ ...watchdogOptions, lastReboot: readLastReboot(stateFile) });
  const nightly = restartChromeAt === null ? null : clockMinutes(restartChromeAt);
  let child = null;
  let timer = null;
  let stopped = true;
  let busy = false; // riavvio di Chrome in corso (o in attesa dopo un crash)
  let crashWait = null; // timer dell'attesa prima di riavviare Chrome dopo un crash
  let lastAction = null;
  let nightlyDone = null; // giorno dell'ultimo riavvio notturno
  let token = null; // codice dell'ultimo Chrome avviato

  function note(action, reason) {
    lastAction = { action, reason, at: new Date(now()).toISOString() };
  }

  async function startChrome() {
    await killOrphans(profileDir);
    if (stopped) return; // fermato durante l'attesa: niente Chrome
    cleanExit(profileDir);
    token = randomBytes(16).toString('hex');
    const c = launch({ binary, args: chromeArgs({ url: withToken(url, token), profileDir, debugPort, kiosk }) });
    child = c;
    c.on('error', (err) => {
      // Es. binario mancante: arriva 'error' senza 'exit'.
      if (child === c) child = null;
      log.warn(`Chrome non avviato o in errore: ${err.message}`);
    });
    c.on('exit', (code, signal) => {
      if (child !== c) return; // uscita voluta: riavvio o stop
      child = null;
      if (stopped) return;
      log.warn(`Chrome è uscito da solo (codice ${code}, segnale ${signal})`);
      perform(watchdog.crashed(now()), { afterCrash: true });
    });
    watchdog.chromeStarted(now());
  }

  // Dopo un crash si aspetta prima di rilanciare: 2 s, 4 s, 8 s... fino a 60 s. Intanto busy blocca
  // gli altri riavvii (watchdog e notturno).
  function restartAfterWait() {
    const recent = watchdog.status(now()).restartsRecent;
    const ms = Math.min(CRASH_WAIT_MS * 2 ** Math.max(recent - 1, 0), CRASH_WAIT_MAX_MS);
    busy = true;
    crashWait = setTimer(() => {
      crashWait = null;
      busy = false;
      restart();
    }, ms);
    return ms;
  }

  async function restart() {
    if (busy) return;
    busy = true;
    try {
      const old = child;
      child = null;
      await close(old);
      if (!stopped) await startChrome();
    } catch (err) {
      log.error(`Riavvio di Chrome non riuscito: ${err.message}`);
    } finally {
      busy = false;
    }
  }

  function perform(decision, { afterCrash = false } = {}) {
    if (!decision || stopped) return;
    const { action, reason } = decision;
    note(action, reason);
    if (action === 'reload') {
      log.warn(`Renderer: ${reason}, ricarico la pagina`);
      reload().catch((err) => log.warn(`Ricarica della pagina non riuscita: ${err.message}`));
    } else if (action === 'restart' && afterCrash) {
      const ms = restartAfterWait();
      log.warn(`Renderer: ${reason}, riavvio Chrome tra ${ms / 1000} s`);
    } else if (action === 'restart') {
      log.warn(`Renderer: ${reason}, riavvio Chrome`);
      restart();
    } else if (action === 'reboot') {
      if (!reboot) {
        log.error(`Renderer: ${reason}; riavvio del Mac disattivato, riavvio Chrome`);
        restart();
        return;
      }
      log.error(`Renderer: ${reason}, riavvio il Mac`);
      try {
        mkdirSync(dirname(stateFile), { recursive: true });
        writeFileSync(stateFile, JSON.stringify({ lastReboot: now() }));
      } catch (err) {
        log.warn(`Ora del riavvio non salvata: ${err.message}`);
      }
      restartMac().catch((err) => {
        log.error(`Riavvio del Mac non riuscito: ${err.message}`);
        restart();
      });
    }
  }

  function inNightlyWindow(t) {
    if (nightly === null) return null;
    const { date, minutes } = localParts(t, timezone);
    return minutes >= nightly && minutes < nightly + NIGHTLY_WINDOW_MIN ? date : null;
  }

  function tick() {
    if (stopped || busy) return;
    const t = now();
    const night = inNightlyWindow(t);
    if (night !== null && nightlyDone !== night) {
      nightlyDone = night;
      note('restart', 'riavvio notturno');
      log.info('Riavvio notturno di Chrome');
      restart();
      return;
    }
    perform(watchdog.tick(t));
  }

  return {
    async start() {
      if (!stopped) return;
      stopped = false;
      // Server partito durante la finestra notturna: Chrome è appena stato avviato, niente riavvio.
      nightlyDone = inNightlyWindow(now());
      try {
        await startChrome();
      } catch (err) {
        log.error(`Chrome non avviato: ${err.message}`);
      }
      if (!stopped) timer = setInterval(tick, tickMs);
    },
    async stop() {
      stopped = true;
      token = null;
      clearInterval(timer);
      timer = null;
      if (crashWait !== null) {
        clearTimer(crashWait);
        crashWait = null;
        busy = false;
      }
      const old = child;
      child = null;
      await close(old);
    },
    token: () => token,
    beat(msg) {
      watchdog.beat(msg, now());
    },
    tick,
    status() {
      const w = watchdog.status(now());
      return {
        enabled: true,
        running: child !== null,
        pid: child?.pid ?? null,
        startedAt: iso(w.startedAt),
        lastHealthy: iso(w.lastHealthy),
        restartsRecent: w.restartsRecent,
        lastReboot: iso(w.lastReboot),
        lastAction,
      };
    },
  };
}
