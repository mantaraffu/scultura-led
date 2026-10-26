// DOM finto per provare il pannello in Node: va importato per primo nei test del pannello.
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8080/panel/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;

// Preact rimanda gli effetti a requestAnimationFrame: in Node non c'è, senza questo aspetterebbero ~100 ms.
globalThis.requestAnimationFrame = (cb) => setTimeout(() => cb(Date.now()), 0);
globalThis.cancelAnimationFrame = (id) => clearTimeout(id);

const { html, render } = await import('#preact');
export { html };

let root = null;

export function mount(vnode) {
  if (root) render(null, root);
  document.body.innerHTML = '<div id="app"></div>';
  root = document.getElementById('app');
  render(vnode, root);
  return root;
}

// Lascia finire gli aggiornamenti di Preact e le promesse in sospeso.
export async function settle() {
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 0));
}

const need = (el) => {
  if (!el) throw new Error('elemento non trovato');
  return el;
};

export function click(el) {
  need(el).dispatchEvent(new window.Event('click', { bubbles: true }));
}

export function setValue(el, value, type = 'change') {
  need(el).value = String(value);
  el.dispatchEvent(new window.Event(type, { bubbles: true }));
}

export function setChecked(el, checked) {
  need(el).checked = checked;
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
}

export function submit(form) {
  need(form).dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

export const button = (r, label) => [...r.querySelectorAll('button')].find((b) => b.textContent.trim() === label) ?? null;
export const buttonLike = (r, label) => [...r.querySelectorAll('button')].find((b) => b.textContent.includes(label)) ?? null;
export const text = (r) => r.textContent.replace(/\s+/g, ' ');
