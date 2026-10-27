// Colla con il browser: WebSocket, istanza p5, heartbeat e miniatura. La logica sta in engine.js.
import { resolveLayout, STRIP_W, HEIGHT } from '../shared/layout.js';
import { createData } from './data.js';
import { createEngine, FALLBACK } from './engine.js';
import { buildCatalog } from './catalog.js';

// Nel kit osservA() mostra la catena dato => variabile => forma; sull'opera non fa nulla.
globalThis.osserva ??= () => {};

const query = new URLSearchParams(location.search);
const token = query.get('token'); // codice dato dal supervisore a questo Chrome
const data = createData();
const thumb = Object.assign(document.createElement('canvas'), { width: 128, height: 224 });
let engine = null;
let display = null;
let initialScene = null;
let canvas = null;
let socket = null;
let layoutKey = null;
let retryMs = 1000;
let beats = 0;
let lastFrameLog = -Infinity;
let catalog = null; // scene caricate, da mandare al server (nome, autore, parametri)
const load = (file) => import(`/scenes/${encodeURIComponent(file)}?v=${Date.now()}`);

function sendCatalog() {
  if (catalog && socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'catalog', scenes: catalog }));
}

function connect() {
  const auth = token ? `&token=${encodeURIComponent(token)}` : '';
  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=renderer${auth}`);
  socket.onopen = () => { retryMs = 1000; sendCatalog(); };
  socket.onmessage = (ev) => {
    let msg;
    try { msg = JSON.parse(ev.data); } catch { return; }
    if (msg.type === 'snapshot') onSnapshot(msg);
    else if (msg.type === 'reading') data.add(msg.readings);
    else if (msg.type === 'command') {
      if (msg.command === 'softBrightness') display = { ...display, softBrightness: msg.value };
      else if (msg.command === 'softBlackout') display = { ...display, softBlackout: msg.value };
      engine?.command(msg);
    }
  };
  socket.onclose = () => {
    socket = null;
    setTimeout(connect, retryMs);
    retryMs = Math.min(retryMs * 2, 10000);
  };
}

// Ripiego software di luminosità e blackout indicato dal server nello snapshot.
function applyDisplay() {
  if (!engine || !display) return;
  engine.command({ command: 'softBrightness', value: display.softBrightness });
  engine.command({ command: 'softBlackout', value: display.softBlackout });
}

function onSnapshot(snap) {
  data.load(snap);
  display = snap.display ?? null;
  applyDisplay();
  initialScene = snap.scene ?? null;
  // Server riavviato senza ricaricare la pagina: si torna alla scena che la playlist ha in corso.
  if (engine && initialScene && !query.get('scene') && engine.state().scene !== initialScene.name) {
    engine.show(initialScene.name, initialScene.params ?? {});
  }
  const key = JSON.stringify(snap.layout ?? {});
  if (layoutKey === null) {
    layoutKey = key;
    start(resolveLayout(snap.layout ?? {}));
  } else if (key !== layoutKey) {
    location.reload(); // layout cambiato: si riparte da capo
  }
}

function start(layout) {
  new window.p5((p) => {
    p.setup = () => {
      p.pixelDensity(1);
      canvas = p.createCanvas(STRIP_W, HEIGHT);
      canvas.position(layout.origin.x, layout.origin.y);
      p.frameRate(60);
      engine = createEngine({
        p,
        layout,
        data,
        load,
        onReload: () => location.reload(),
      });
      applyDisplay();
      if (query.get('pattern')) engine.command({ command: 'testPattern', name: query.get('pattern') });
      fetch('/api/scenes')
        .then((res) => res.json())
        .then(({ scenes }) => {
          engine.setScenes(scenes);
          buildCatalog(scenes, load).then((c) => {
            catalog = c;
            sendCatalog();
          });
          const wanted = query.get('scene');
          if (wanted) engine.show(wanted);
          else if (initialScene) engine.show(initialScene.name, initialScene.params ?? {});
          else engine.show(scenes[0] ?? FALLBACK);
        })
        .catch(() => engine.show(FALLBACK));
      setInterval(beat, 1000);
    };
    p.draw = () => {
      try {
        engine.frame(performance.now());
      } catch (err) {
        engine.frameError(err);
        const now = performance.now();
        if (now - lastFrameLog >= 10000) {
          lastFrameLog = now;
          console.error('Frame non disegnato:', err);
        }
      }
    };
  });
}

function beat() {
  if (!engine || socket?.readyState !== WebSocket.OPEN) return;
  const msg = engine.heartbeat(performance.now());
  if (++beats % 2 === 0) {
    thumb.getContext('2d').drawImage(canvas.elt, 0, 0, thumb.width, thumb.height);
    msg.thumbnail = thumb.toDataURL('image/jpeg', 0.7);
  }
  socket.send(JSON.stringify(msg));
}

connect();
