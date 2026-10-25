import { normalizeParams } from '../shared/params.js';

// Catalogo delle scene per il pannello: nome, autore, spazio e parametri dichiarati.
// Una scena che non si carica resta nel catalogo con il solo nome del file e l'errore.
export async function buildCatalog(files, load) {
  const out = [];
  for (const file of files) {
    try {
      const scene = (await load(file))?.default;
      out.push({
        file,
        name: typeof scene?.name === 'string' ? scene.name : file,
        author: typeof scene?.author === 'string' ? scene.author : null,
        space: scene?.space === 'panorama' ? 'panorama' : 'strip',
        params: normalizeParams(scene?.params),
        error: null,
      });
    } catch (err) {
      out.push({ file, name: file, author: null, space: 'strip', params: {}, error: String(err?.message ?? err).slice(0, 300) });
    }
  }
  return out;
}
