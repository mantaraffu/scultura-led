import { spawn as nodeSpawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

// Flag della spec §8, più quelli che impediscono a Chrome di rallentare una finestra "in secondo piano".
// La porta di debug serve a ricaricare la pagina: Chrome la apre solo su 127.0.0.1.
export function chromeArgs({ url, profileDir, debugPort, kiosk = true }) {
  return [
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${debugPort}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--force-device-scale-factor=1',
    '--noerrdialogs',
    '--disable-session-crashed-bubble',
    '--disable-infobars',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--disable-features=Translate,MediaRouter',
    '--autoplay-policy=no-user-gesture-required',
    '--overscroll-history-navigation=0',
    '--disable-pinch',
    '--check-for-update-interval=31536000',
    '--window-position=0,0',
    ...(kiosk ? ['--kiosk'] : ['--window-size=640,1000']),
    url,
  ];
}

export function launchChrome({ binary = CHROME, args, spawn = nodeSpawn }) {
  return spawn(binary, args, { stdio: 'ignore' });
}

// Chiude Chrome: SIGTERM, poi SIGKILL se dopo graceMs è ancora vivo. Se nemmeno dopo killWaitMs
// arriva l'uscita, si risolve comunque: chi chiama deve poter proseguire.
export function stopChrome(child, { graceMs = 5000, killWaitMs = 3000 } = {}) {
  return new Promise((resolve) => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return resolve();
    let giveUp = null;
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      giveUp = setTimeout(resolve, killWaitMs);
    }, graceMs);
    child.once('exit', () => {
      clearTimeout(timer);
      clearTimeout(giveUp);
      resolve();
    });
    child.kill('SIGTERM');
  });
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Chiude un Chrome rimasto da un server precedente con lo stesso profilo: altrimenti il nuovo avvio
// passerebbe l'indirizzo al vecchio processo, che aprirebbe solo una finestra in più.
export async function killProfile(profileDir, { run = spawnSync, waitMs = 5000 } = {}) {
  const pattern = `--user-data-dir=${escapeRe(profileDir)}( |$)`;
  const alive = () => run('pgrep', ['-f', '--', pattern]).status === 0;
  if (!alive()) return false;
  run('pkill', ['-f', '--', pattern]);
  for (let waited = 0; waited < waitMs && alive(); waited += 100) await new Promise((r) => setTimeout(r, 100));
  if (alive()) run('pkill', ['-9', '-f', '--', pattern]);
  return true;
}

// Dopo un'uscita forzata Chrome proporrebbe di "ripristinare le pagine": l'ultima uscita si segna come regolare.
export function markCleanExit(profileDir) {
  const file = join(profileDir, 'Default', 'Preferences');
  if (!existsSync(file)) return false;
  try {
    const prefs = JSON.parse(readFileSync(file, 'utf8'));
    prefs.profile = { ...prefs.profile, exit_type: 'Normal', exited_cleanly: true };
    writeFileSync(file, JSON.stringify(prefs));
    return true;
  } catch {
    return false;
  }
}
