import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// Niente browser nei test: si controlla il testo del foglio di stile.
const css = readFileSync(new URL('../../panel/style.css', import.meta.url), 'utf8');
const [phone, desktop] = css.split('@media (min-width: 900px)');
const rule = (src, selector) => {
  const m = new RegExp(`(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`).exec(src);
  assert.ok(m, `regola ${selector} non trovata`);
  return m[1];
};

test('accesso largo al massimo 420 px, con 16 px di margine per lato sul telefono', () => {
  assert.match(rule(phone, '.login'), /width: min\(420px, calc\(100% - 32px\)\)/);
});

test('messaggi: sotto la tacca del telefono; su PC sopra la barra Salva', () => {
  assert.match(rule(phone, '.toast'), /top: calc\(12px \+ env\(safe-area-inset-top, 0px\)\)/);
  assert.match(rule(desktop, '  .toast'), /bottom: 90px/);
});

test('le parole lunghe vanno a capo invece di allargare la pagina', () => {
  assert.match(rule(phone, '.rows dd, .events li, .toast, .alert span'), /overflow-wrap: anywhere/);
});
