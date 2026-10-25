// Prova lunga: tanti cambi di scena di fila, controllando canvas, memoria JS, fps ed errori del renderer.
//   npm run soak -- [cambi] [ms tra un cambio e l'altro]       (predefiniti: 1000 e 2000)
// Serve il server avviato con il supervisore acceso (Chrome in finestra, porta di debug 9223):
// npm run dev:soak (come npm run dev, con config/supervisor.soak.json).
import { pathToFileURL } from 'node:url';
import { findPage, openSession } from '../supervisor/cdp.js';

const MAX_HEARTBEAT_AGE_S = 10;

export function verdict(samples) {
  if (samples.length < 2) return { ok: false, problems: ['meno di due campioni'] };
  const first = samples[0];
  const last = samples.at(-1);
  const problems = [];
  if (last.canvases > first.canvases + 2) problems.push(`canvas in aumento: ${first.canvases} → ${last.canvases}`);
  if (last.heapMB > first.heapMB * 1.5 && last.heapMB - first.heapMB > 50) {
    problems.push(`memoria JS in aumento: ${first.heapMB} → ${last.heapMB} MB`);
  }
  if (samples.some((s) => typeof s.canvases !== 'number')) problems.push('conteggio dei canvas non numerico');
  const stopped = samples.filter((s) => s.fps === 0).map((s) => s.changes);
  if (stopped.length > 0) problems.push(`renderer fermo (fps 0) dopo ${stopped.join(', ')} cambi`);
  const stale = samples.filter((s) => s.heartbeatAgeS > MAX_HEARTBEAT_AGE_S).map((s) => s.changes);
  if (stale.length > 0) problems.push(`heartbeat del renderer vecchio di oltre ${MAX_HEARTBEAT_AGE_S} s dopo ${stale.join(', ')} cambi`);
  if (last.frameErrors > 0) problems.push(`frame in errore alla fine: ${last.frameErrors}`);
  return { ok: problems.length === 0, problems };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Se la sessione DevTools è caduta, Chrome è stato chiuso (watchdog o riavvio notturno): lo si dice chiaro.
export function failureMessage(err, session) {
  if (session?.closed) return `Chrome è stato riavviato durante la prova (sessione DevTools caduta: ${err.message})`;
  return err.message;
}

let session = null;

async function main() {
  const [changes = 1000, intervalMs = 2000] = process.argv.slice(2).map(Number);
  const base = `http://127.0.0.1:${Number(process.env.PORT ?? 8099)}`;
  const debugPort = Number(process.env.DEBUG_PORT ?? 9223);
  const { scenes } = await (await fetch(`${base}/api/scenes`)).json();
  if (scenes.length < 2) throw new Error('servono almeno due scene in scenes/');

  const page = await findPage({ port: debugPort });
  session = await openSession(page.webSocketDebuggerUrl);
  await session.call('Performance.enable');

  async function sample(n) {
    await session.call('HeapProfiler.collectGarbage');
    const { result } = await session.call('Runtime.evaluate', { expression: 'document.querySelectorAll("canvas").length', returnByValue: true });
    const { metrics } = await session.call('Performance.getMetrics');
    const heap = metrics.find((m) => m.name === 'JSHeapUsedSize')?.value ?? 0;
    const { renderer } = await (await fetch(`${base}/api/status`)).json();
    if (!renderer) throw new Error('il renderer non è collegato (nessun heartbeat in /api/status)');
    const heartbeatAgeS = Math.round((Date.now() - Date.parse(renderer.lastHeartbeat)) / 1000);
    const s = {
      changes: n,
      canvases: result.value,
      heapMB: Math.round(heap / 1048576),
      fps: renderer.fps ?? null,
      heartbeatAgeS: Number.isFinite(heartbeatAgeS) ? heartbeatAgeS : null,
      frameErrors: renderer?.frameErrors?.count ?? 0,
      errors: renderer?.errors?.length ?? 0,
    };
    console.log(JSON.stringify(s));
    return s;
  }

  const samples = [await sample(0)];
  for (let n = 1; n <= changes; n++) {
    const res = await fetch(`${base}/api/command`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ command: 'scene', name: scenes[n % scenes.length] }),
    });
    if (!res.ok) throw new Error(`comando rifiutato (HTTP ${res.status})`);
    if (!(await res.json()).renderers) throw new Error('nessun renderer collegato: il comando non arriva a nessuno');
    await sleep(intervalMs);
    if (n % 50 === 0 || n === changes) samples.push(await sample(n));
  }
  session.close();
  const { ok, problems } = verdict(samples);
  console.log(ok ? 'Prova lunga superata.' : `Problemi:\n- ${problems.join('\n- ')}`);
  process.exit(ok ? 0 : 1);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`Prova lunga interrotta: ${failureMessage(err, session)}`);
    process.exit(1);
  });
}
