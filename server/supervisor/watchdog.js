// Decide come intervenire quando il renderer non dà segni di vita (spec §8). Non tocca Chrome:
// restituisce l'azione e il supervisore la esegue. Tempi in ms.
export function createWatchdog({
  silenceMs = 10000, reloadWaitMs = 15000, startupMs = 30000,
  restartWindowMs = 10 * 60000, maxRestarts = 3, rebootGapMs = 60 * 60000, lastReboot = null,
  stuckMs = 5 * 60000, stuckGapMs = 30 * 60000,
} = {}) {
  let startedAt = null;
  let lastHealthy = null;
  let reloadAt = null;
  let restarts = [];
  let rebootAt = lastReboot;
  let stuckSince = null;
  let stuckReloadAt = null;

  // Sano: disegna (fps > 0) e l'ultimo frame non è fallito.
  const healthy = (msg) => Number.isFinite(msg?.fps) && msg.fps > 0 && !(msg.frameErrors?.count > 0);
  // Senza una scena vera (con blackout o pattern di collaudo è normale).
  const stuck = (msg) => !msg.blackout && !msg.testPattern && (msg.scene == null || msg.scene === 'fallback');

  // Orologio tornato indietro (es. correzione NTP): sposta i tempi di sessione per tenere le durate.
  // rebootAt resta in ora di muro, ma non oltre t: un valore futuro non deve bloccare i riavvii.
  let lastT = null;
  function sync(t) {
    if (lastT !== null && t < lastT) {
      const d = t - lastT;
      const sh = (v) => (v === null ? null : v + d);
      startedAt = sh(startedAt);
      lastHealthy = sh(lastHealthy);
      reloadAt = sh(reloadAt);
      stuckSince = sh(stuckSince);
      stuckReloadAt = sh(stuckReloadAt);
      restarts = restarts.map((r) => r + d).filter((r) => r <= t);
    }
    lastT = t;
    if (rebootAt !== null && rebootAt > t) rebootAt = t;
  }

  function started(t) {
    sync(t);
    startedAt = t;
    lastHealthy = null;
    reloadAt = null;
    stuckSince = null;
  }

  function escalate(t, reason) {
    sync(t);
    restarts = restarts.filter((r) => t - r < restartWindowMs);
    started(t); // si riparte con la tolleranza d'avvio anche se il riavvio non va a buon fine
    if (restarts.length >= maxRestarts && (rebootAt === null || t - rebootAt >= rebootGapMs)) {
      rebootAt = t;
      restarts = [];
      return { action: 'reboot', reason: `${maxRestarts} riavvii di Chrome in ${restartWindowMs / 60000} minuti` };
    }
    restarts.push(t);
    return { action: 'restart', reason };
  }

  return {
    chromeStarted: started,
    beat(msg, t) {
      sync(t);
      if (healthy(msg)) {
        lastHealthy = t;
        reloadAt = null;
      }
      if (msg && stuck(msg)) stuckSince ??= t;
      else stuckSince = null;
    },
    crashed: (t) => escalate(t, 'Chrome è uscito'),
    tick(t) {
      sync(t);
      if (startedAt === null) return null;
      const since = lastHealthy ?? startedAt;
      if (t - since >= (lastHealthy === null ? startupMs : silenceMs)) {
        if (reloadAt === null) {
          reloadAt = t;
          return {
            action: 'reload',
            reason: lastHealthy === null ? 'nessun heartbeat sano dopo l\'avvio di Chrome' : `nessun heartbeat sano da ${silenceMs / 1000} s`,
          };
        }
        if (t - reloadAt >= reloadWaitMs) return escalate(t, `nessun heartbeat sano ${reloadWaitMs / 1000} s dopo la ricarica`);
        return null;
      }
      if (stuckSince !== null && t - stuckSince >= stuckMs && (stuckReloadAt === null || t - stuckReloadAt >= stuckGapMs)) {
        stuckReloadAt = t;
        stuckSince = null;
        return { action: 'reload', reason: `nessuna scena da ${stuckMs / 60000} minuti` };
      }
      return null;
    },
    status: (t) => (sync(t), {
      startedAt,
      lastHealthy,
      restartsRecent: restarts.filter((r) => t - r < restartWindowMs).length,
      lastReboot: rebootAt,
    }),
  };
}
