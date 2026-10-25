import { watch } from 'node:fs';

const isScene = (name) => name.endsWith('.js') && !name.startsWith('.') && !name.startsWith('_');

// Avvisa (una volta, dopo debounceMs di calma) quando un file di scena viene aggiunto, cambiato o tolto.
export function watchScenes({ dir, onChange, debounceMs = 300, log = { warn() {} } }) {
  let timer = null;
  let watcher;
  try {
    watcher = watch(dir, (event, name) => {
      // name può mancare su alcuni sistemi: nel dubbio si avvisa.
      if (name != null && !isScene(String(name))) return;
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        try {
          onChange();
        } catch (err) {
          log.warn(`Scene: ${err.message}`);
        }
      }, debounceMs);
    });
    watcher.on('error', (err) => log.warn(`Cartella delle scene non più sorvegliata (${err.code ?? 'errore'})`));
  } catch (err) {
    // Niente err.message: contiene il percorso, che nei log e nello stato non deve comparire.
    log.warn(`Cartella delle scene non sorvegliata (${err.code ?? 'errore'})`);
    return { close() {} };
  }
  return {
    close() {
      clearTimeout(timer);
      watcher.close();
    },
  };
}
