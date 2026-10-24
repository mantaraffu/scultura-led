import { spaceSize, sourceCopies, outputCopies, STRIP_W, HEIGHT } from '../shared/layout.js';
import { makeContext, resolveParams } from './context.js';
import { createGuard, createRotation } from './guard.js';
import { patterns } from './testpatterns.js';
import fallbackScene from './fallback.js';

export const FALLBACK = 'fallback';
const FADE_MS = 2000;
const MAX_ERRORS = 20;

function checkScene(mod) {
  const scene = mod?.default;
  if (!scene || typeof scene.draw !== 'function') throw new Error('il modulo non esporta una scena con draw()');
  return scene;
}

// p5 1.11.13: Graphics.remove() su un buffer 2D lancia (il Renderer2D eredita p5.Element.remove
// e cerca _elements nel buffer). Se succede si libera a mano: canvas fuori dal DOM, buffer fuori da p._elements.
function release(p, g) {
  try {
    g.remove();
  } catch {
    g.canvas?.remove?.();
    const i = p._elements?.indexOf(g) ?? -1;
    if (i >= 0) p._elements.splice(i, 1);
  }
}

export function createEngine({ p, layout, data, load, onReload = () => {}, log = console }) {
  const rotation = createRotation();
  const guard = createGuard();
  const errors = [];
  const mix = p.createGraphics(STRIP_W, HEIGHT);
  const patternStrip = p.createGraphics(STRIP_W, HEIGHT);
  mix.pixelDensity(1);
  patternStrip.pixelDensity(1);

  let current = null;
  let previous = null;
  let fadeStart = null;
  let brightness = 1;
  let blackout = false;
  let testPattern = null;
  let loadToken = 0;

  function broken(file, err) {
    const message = String(err?.message ?? err).slice(0, 300);
    errors.push({ scene: file, message, at: new Date().toISOString() });
    if (errors.length > MAX_ERRORS) errors.shift();
    log.warn(`Scena ${file}: ${message}`);
    if (file !== FALLBACK) rotation.markBroken(file);
  }

  function dispose(slot) {
    if (!slot) return;
    release(p, slot.buffer);
    if (slot.strip !== slot.buffer) release(p, slot.strip);
  }

  function advance() {
    return show(rotation.next() ?? FALLBACK);
  }

  // La scena corrente non funziona più: si libera e si passa alla successiva.
  function abandon(err) {
    const { file } = current;
    broken(file, err);
    dispose(current);
    current = null;
    if (file !== FALLBACK) advance();
  }

  async function show(file, params = {}) {
    const token = ++loadToken;
    let scene;
    try {
      scene = file === FALLBACK ? fallbackScene : checkScene(await load(file));
    } catch (err) {
      if (token !== loadToken) return;
      broken(file, err);
      return advance();
    }
    if (token !== loadToken) return;
    return begin(file, scene, params);
  }

  function begin(file, scene, params) {
    const space = scene.space === 'panorama' ? 'panorama' : 'strip';
    const { width, height } = spaceSize(layout, space);
    let slot = null;
    try {
      const buffer = scene.webgl ? p.createGraphics(width, height, p.WEBGL) : p.createGraphics(width, height);
      buffer.pixelDensity(1);
      const strip = space === 'strip' ? buffer : p.createGraphics(STRIP_W, HEIGHT);
      if (strip !== buffer) strip.pixelDensity(1);
      const ctx = makeContext({ p: buffer, layout, space, params: resolveParams(scene.params, params), brightness });
      slot = { file, scene, space, buffer, strip, ctx, startedAt: null };
      scene.setup?.(buffer, ctx);
    } catch (err) {
      dispose(slot);
      broken(file, err);
      return file === FALLBACK ? undefined : advance();
    }
    dispose(previous);
    previous = current;
    fadeStart = null;
    current = slot;
    if (file !== FALLBACK) rotation.select(file);
    guard.reset();
  }

  function render(slot, t) {
    slot.startedAt ??= t;
    slot.ctx.time = (t - slot.startedAt) / 1000;
    slot.ctx.brightness = brightness;
    try {
      slot.scene.draw(slot.buffer, slot.ctx, data);
    } catch (err) {
      broken(slot.file, err);
      return false;
    }
    if (slot.strip !== slot.buffer) {
      slot.strip.background(0);
      for (const c of sourceCopies(layout, slot.space)) {
        slot.strip.image(slot.buffer, c.dx, 0, c.w, HEIGHT, c.sx, 0, c.w, HEIGHT);
      }
    }
    return true;
  }

  // Disegna le scene attive e restituisce la striscia da mandare sulle colonne.
  function composite(t) {
    if (previous) {
      fadeStart ??= t;
      if (t - fadeStart >= FADE_MS || !render(previous, t)) {
        dispose(previous);
        previous = null;
      }
    }
    if (current && !render(current, t)) {
      dispose(current);
      current = null;
      advance();
    }
    if (!current) return previous?.strip ?? null;
    if (!previous) return current.strip;
    mix.background(0);
    mix.image(previous.strip, 0, 0);
    mix.tint(255, (255 * (t - fadeStart)) / FADE_MS);
    mix.image(current.strip, 0, 0);
    mix.noTint();
    return mix;
  }

  function frame(t) {
    p.background(0);
    if (blackout) return;
    let strip;
    if (testPattern) {
      patternStrip.background(0);
      patterns[testPattern](patternStrip, layout);
      strip = patternStrip;
    } else {
      strip = composite(t);
    }
    if (strip) {
      for (const c of outputCopies(layout)) p.image(strip, c.dx, 0, c.w, HEIGHT, c.sx, 0, c.w, HEIGHT);
    }
    if (brightness < 1) {
      p.noStroke();
      p.fill(0, 255 * (1 - brightness));
      p.rect(0, 0, STRIP_W, HEIGHT);
    }
    if (!testPattern && current && current.file !== FALLBACK && guard.sample(t, p.frameRate())) {
      abandon(new Error('meno di 30 fps per 10 s'));
    }
  }

  function command(msg) {
    switch (msg?.command) {
      case 'scene':
        return typeof msg.name === 'string' ? show(msg.name, msg.params ?? {}) : undefined;
      case 'params':
        if (current) current.ctx.params = resolveParams(current.scene.params, { ...current.ctx.params, ...(msg.params ?? {}) });
        return undefined;
      case 'softBrightness':
        if (Number.isFinite(msg.value)) brightness = Math.min(1, Math.max(0, msg.value));
        return undefined;
      case 'softBlackout':
        blackout = msg.value === true;
        guard.reset();
        return undefined;
      case 'testPattern':
        testPattern = typeof msg.name === 'string' && Object.hasOwn(patterns, msg.name) ? msg.name : null;
        guard.reset();
        return undefined;
      case 'reload':
        onReload();
        return undefined;
      default:
        return undefined;
    }
  }

  return {
    show,
    next: advance,
    frame,
    command,
    setScenes: (files) => rotation.setList(files),
    heartbeat: () => ({
      type: 'heartbeat',
      fps: Math.round(p.frameRate()),
      scene: current?.file ?? null,
      testPattern,
      blackout,
      brightness,
      errors: errors.slice(),
    }),
    state: () => ({ scene: current?.file ?? null, previous: previous?.file ?? null, brightness, blackout, testPattern }),
  };
}
