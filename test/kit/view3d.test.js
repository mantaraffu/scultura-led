import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  facePlacement, faceUv, facePanels, quickViews, webglAvailable, createView3d, NO_WEBGL,
  BASE_H_MM, FACE_H_MM, FACE_TILT_DEG, FACE_BASE_DIST_MM,
} from '../../kit/panels/view3d.js';
import { resolveLayout, COLUMNS } from '#shared/layout.js';

const layout = resolveLayout({});
const dist = (p) => Math.hypot(p.x, p.z);
const vicino = (a, b, tolleranza, che) => assert.ok(Math.abs(a - b) <= tolleranza, `${che}: ${a} invece di ${b}`);

test('3D: le quattro facce stanno sulle diagonali, a 90° una dall\'altra', () => {
  const posti = [0, 1, 2, 3].map((i) => facePlacement(layout, i));
  for (const p of posti) vicino(dist(p.bottom), FACE_BASE_DIST_MM / 1000, 0.001, 'distanza dall\'asse alla base');
  // angoli 45, 135, 225, 315: in pianta formano una X
  const angoli = posti.map((p) => (Math.atan2(-p.bottom.z, p.bottom.x) * 180) / Math.PI);
  angoli.forEach((a, i) => vicino(((a % 360) + 360) % 360, layout.faceAngles[i], 0.01, `angolo faccia ${i}`));
  assert.throws(() => facePlacement(layout, 4), RangeError);
  assert.equal(posti.length, COLUMNS);
});

test('3D: la faccia parte dal basamento, si apre verso l\'alto e guarda fuori', () => {
  const p = facePlacement(layout, 0);
  vicino(p.bottom.y, BASE_H_MM / 1000, 0.001, 'la faccia parte dal piano del basamento');
  vicino(p.top.y, 4.25, 0.02, 'in cima arriva verso i 4250 mm');
  // in cima è più lontana dall'asse: circa 3500 * sin(4°) = 244 mm
  const sporgenza = dist(p.top) - dist(p.bottom);
  vicino(sporgenza, (FACE_H_MM / 1000) * Math.sin((FACE_TILT_DEG * Math.PI) / 180), 0.001, 'sporgenza in cima');
  assert.ok(sporgenza > 0.2, 'la faccia si apre verso l\'alto, non verso l\'asse');
  // il centro sta a metà, e la faccia è lunga quanto deve
  const lunghezza = Math.hypot(p.top.x - p.bottom.x, p.top.y - p.bottom.y, p.top.z - p.bottom.z);
  vicino(lunghezza, FACE_H_MM / 1000, 0.001, 'altezza della faccia');
  vicino(p.center.y, (p.bottom.y + p.top.y) / 2, 1e-9, 'centro');
  // il verso "fuori" punta via dall'asse
  assert.ok(p.out.x * p.bottom.x + p.out.z * p.bottom.z > 0, 'la faccia guarda verso l\'esterno');
});

test('3D: ogni faccia prende la sua colonna della striscia', () => {
  assert.deepEqual(faceUv(0), { u0: 0, u1: 0.25 });
  assert.deepEqual(faceUv(3), { u0: 0.75, u1: 1 });
});

test('3D: la faccia è fatta dei quattro pannelli veri, e segue smallPanel', () => {
  const sopra = facePanels(resolveLayout({ smallPanel: 'top' }), 0);
  assert.equal(sopra.length, 4);
  assert.equal(sopra[0].small, true, 'col pannello piccolo in cima, il primo è quello piccolo');
  assert.equal(sopra.at(-1).small, false);
  // le altezze rimettono insieme i 3500 mm
  const totale = sopra.reduce((t, p) => t + p.height, 0);
  vicino(totale, FACE_H_MM / 1000, 1e-9, 'somma delle altezze');
  // il piccolo è alto un quarto degli altri (128 px contro 256)
  vicino(sopra[0].height, sopra[1].height / 2, 1e-9, 'altezza del pannello piccolo');
  // i pannelli coprono la colonna senza buchi né sovrapposizioni
  vicino(sopra[0].uv.v1, 1, 1e-9, 'il primo pannello arriva in cima');
  vicino(sopra.at(-1).uv.v0, 0, 1e-9, 'l\'ultimo arriva in fondo');
  for (let i = 1; i < sopra.length; i++) vicino(sopra[i].uv.v1, sopra[i - 1].uv.v0, 1e-9, 'pannelli attaccati');

  const sotto = facePanels(resolveLayout({ smallPanel: 'bottom' }), 0);
  assert.equal(sotto[0].small, false);
  assert.equal(sotto.at(-1).small, true, 'con smallPanel "bottom" il piccolo sta in basso');

  // il pannello in cima sta più in alto e più lontano dall\'asse di quello in fondo
  assert.ok(sopra[0].center.y > sopra.at(-1).center.y);
  assert.ok(dist(sopra[0].center) > dist(sopra.at(-1).center));
});

test('3D: viste rapide guardano il centro della scultura', () => {
  const viste = quickViews(layout);
  assert.deepEqual(viste.map((v) => v.id), ['between', 'diagonal', 'top']);
  for (const v of viste) {
    assert.ok(v.label.length > 0);
    assert.ok(Math.hypot(v.position.x, v.position.z) > 0 || v.position.y > 5);
    assert.ok(v.position.y > 0, 'la macchina non va sotto il pavimento');
  }
  // "tra due bracci" sta a metà fra la faccia 0 e la 1
  const fra = viste[0];
  const atteso = (layout.faceAngles[0] + layout.faceAngles[1]) / 2;
  const angolo = (Math.atan2(-fra.position.z, fra.position.x) * 180) / Math.PI;
  vicino(((angolo % 360) + 360) % 360, atteso, 0.01, 'vista tra due bracci');
});

test('3D: senza WebGL si rinuncia con una frase, non con un errore', async () => {
  const doc = { createElement: () => ({ getContext: () => null }) };
  assert.equal(webglAvailable(doc), false);
  const vista = await createView3d({ container: {}, preview: {}, layout, doc });
  assert.equal(vista.ok, false);
  assert.equal(vista.reason, NO_WEBGL);
  assert.match(vista.reason, /tela piatta/);
  vista.dispose();
});

test('3D: senza contenitore lo dice subito', async () => {
  await assert.rejects(() => createView3d({ preview: {}, layout }), /contenitore/);
});
