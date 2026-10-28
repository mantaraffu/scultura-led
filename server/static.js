import { readFile, realpath } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

// mounts: { '/prefisso/': cartella }. null = non servito (il chiamante risponde 404).
export async function serveStatic(mounts, pathname) {
  for (const [prefix, dir] of Object.entries(mounts)) {
    if (!pathname.startsWith(prefix)) continue;
    let rel;
    try {
      rel = decodeURIComponent(pathname.slice(prefix.length));
    } catch {
      return null;
    }
    if (rel === '') rel = 'index.html';
    if (rel.includes('\0') || rel.split(/[/\\]/).some((part) => part.startsWith('.'))) return null;
    const root = resolve(dir);
    const file = resolve(root, rel);
    if (!file.startsWith(root + sep)) return null;
    const type = TYPES[extname(file)];
    if (!type) return null;
    try {
      // Un link simbolico non deve portare fuori dalla cartella.
      const realRoot = await realpath(root);
      const realFile = await realpath(file);
      if (!realFile.startsWith(realRoot + sep)) return null;
      return { type, body: await readFile(realFile) };
    } catch {
      return null;
    }
  }
  return null;
}
