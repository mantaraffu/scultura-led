// Stato in diretta dal server (WebSocket /ws?role=panel), con riconnessione.
const FIRST_WAIT_MS = 1000;
const MAX_WAIT_MS = 15000;

export const liveUrl = (location) => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?role=panel`;

export function connectLive({
  url, onState, onStatus = () => {}, WebSocketImpl = globalThis.WebSocket, setTimer = setTimeout, clearTimer = clearTimeout,
}) {
  let socket = null;
  let timer = null;
  let closed = false;
  let wait = FIRST_WAIT_MS;

  function open() {
    const ws = new WebSocketImpl(url);
    socket = ws;
    ws.onopen = () => {
      wait = FIRST_WAIT_MS;
      onStatus('online');
    };
    ws.onmessage = (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (msg?.type === 'state') onState(msg.state);
    };
    ws.onclose = (ev) => {
      if (socket === ws) socket = null;
      if (closed) return;
      // 1008: sessione non valida, bisogna rifare l'accesso.
      if (ev?.code === 1008) {
        onStatus('denied');
        return;
      }
      onStatus('offline');
      timer = setTimer(() => {
        timer = null;
        open();
      }, wait);
      wait = Math.min(wait * 2, MAX_WAIT_MS);
    };
  }

  open();
  return {
    close() {
      closed = true;
      clearTimer(timer);
      timer = null;
      socket?.close();
    },
  };
}
