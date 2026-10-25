import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { createApp } from '../../server/app.js';
import { writeAdmin } from '../../server/panel/auth.js';

export const PASSWORD = 'password-di-prova';
const quiet = { info() {}, warn() {}, error() {} };
const repo = fileURLToPath(new URL('../..', import.meta.url));

export async function until(fn, ms = 3000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('tempo scaduto');
    await new Promise((r) => setTimeout(r, 20));
  }
}

// Richiesta con Origin e cookie scelti dal test.
export function call(port, method, path, { body, cookie, origin = `http://127.0.0.1:${port}`, type = 'application/json' } = {}) {
  return new Promise((resolve, reject) => {
    const headers = {};
    if (origin) headers.origin = origin;
    if (cookie) headers.cookie = cookie;
    let data = null;
    if (body !== undefined) {
      data = typeof body === 'string' ? body : JSON.stringify(body);
      headers['content-type'] = type;
      headers['content-length'] = Buffer.byteLength(data);
    }
    const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(text); } catch { /* non JSON */ }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    if (data !== null) req.write(data);
    req.end();
  });
}

export const SCENE = "export default { name: 'Prova', draw() {} };\n";

export async function withPanelApp({ scenes = {}, playlist, schedule, panel, vx400, admin = true, ...options } = {}, fn) {
  const root = mkdtempSync(join(tmpdir(), 'app-panel-'));
  const configDir = join(root, 'config');
  const scenesDir = join(root, 'scenes');
  mkdirSync(configDir);
  mkdirSync(scenesDir);
  copyFileSync(join(repo, 'config', 'metrics.json'), join(configDir, 'metrics.json'));
  writeFileSync(join(configDir, 'sources.json'), JSON.stringify({ sources: [] }));
  if (playlist) writeFileSync(join(configDir, 'playlist.json'), JSON.stringify(playlist));
  if (schedule) writeFileSync(join(configDir, 'schedule.json'), JSON.stringify(schedule));
  if (vx400) writeFileSync(join(configDir, 'vx400.json'), JSON.stringify(vx400));
  if (panel) writeFileSync(join(configDir, 'panel.json'), JSON.stringify(panel));
  if (admin) await writeAdmin(join(configDir, 'admin.json'), PASSWORD);
  for (const [name, code] of Object.entries(scenes)) writeFileSync(join(scenesDir, name), code);
  // Un'altra istanza sulle stesse cartelle (come dopo un riavvio): il test la avvia e la ferma.
  const makeApp = (extra = {}) => createApp({ configDir, dataDir: join(root, 'data'), rootDir: repo, scenesDir, port: 0, log: quiet, ...options, ...extra });
  const app = makeApp();
  try {
    const { port } = await app.start();
    const login = async () => {
      const res = await call(port, 'POST', '/api/panel/login', { body: { password: PASSWORD } });
      if (res.status !== 200) throw new Error(`login ${res.status} ${res.text}`);
      return res.headers['set-cookie'][0].split(';')[0];
    };
    const renderer = async () => {
      const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?role=renderer`);
      const received = [];
      ws.on('message', (m) => received.push(JSON.parse(m)));
      await until(() => received.length > 0);
      return { ws, received, commands: () => received.filter((m) => m.type === 'command') };
    };
    await fn({ port, root, configDir, dataDir: join(root, 'data'), makeApp, login, renderer, call: (method, path, opts) => call(port, method, path, opts) });
  } finally {
    await app.stop();
    rmSync(root, { recursive: true, force: true });
  }
}
