import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://127.0.0.1:8080/kit/' });
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.Event = dom.window.Event;
globalThis.localStorage = dom.window.localStorage;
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

export function unmount() {
  if (!root) return;
  render(null, root);
  root = null;
}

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

export const button = (r, label) => [...r.querySelectorAll('button')].find((b) => b.textContent.trim() === label) ?? null;
export const buttonLike = (r, label) => [...r.querySelectorAll('button')].find((b) => b.textContent.includes(label)) ?? null;
export const text = (r) => r.textContent.replace(/\s+/g, ' ');
