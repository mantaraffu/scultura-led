import { normalizeParams } from '../shared/params.js';

const FILE = /^[^/\\]+\.js$/;
const text = (v, max) => (typeof v === 'string' ? v.slice(0, max) : null);

// Il catalogo arriva dal renderer: si tiene solo ciò che ha senso, con testi accorciati.
export function sanitizeCatalog(list) {
  if (!Array.isArray(list)) return [];
  return list
    .slice(0, 500)
    .filter((s) => typeof s?.file === 'string' && s.file.length <= 200 && FILE.test(s.file))
    .map((s) => ({
      file: s.file,
      name: text(s.name, 200) ?? s.file,
      author: text(s.author, 200),
      space: s.space === 'panorama' ? 'panorama' : 'strip',
      params: normalizeParams(s.params),
      error: text(s.error, 300),
    }));
}
