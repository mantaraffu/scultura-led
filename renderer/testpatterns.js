import { COLUMNS, COL_W, HEIGHT, STRIP_W, panels } from '../shared/layout.js';

const FACE_COLORS = [[255, 0, 0], [0, 255, 0], [0, 128, 255], [255, 255, 0]];

function label(g, layout, i, color) {
  const cx = i * COL_W + COL_W / 2;
  g.noStroke();
  g.fill(color);
  g.textAlign(g.CENTER, g.CENTER);
  g.textSize(72);
  g.text(String(i + 1), cx, HEIGHT / 2);
  g.textSize(20);
  g.text(`${layout.faceAngles[i]}°`, cx, HEIGHT / 2 + 60);
}

// Pattern disegnati sulla striscia 512×896 (facce in ordine attorno alla scultura), poi mappati come le scene.
export const patterns = {
  // Una tinta per faccia con numero e angolo: verifica columnOrder.
  columns(g, layout) {
    for (let i = 0; i < COLUMNS; i++) {
      g.noStroke();
      g.fill(...FACE_COLORS[i]);
      g.rect(i * COL_W, 0, COL_W, HEIGHT);
      label(g, layout, i, 0);
    }
  },
  // Griglia di 32 px, contorni dei pannelli e pannello piccolo in magenta: verifica smallPanel.
  panels(g, layout) {
    g.stroke(60);
    g.strokeWeight(1);
    for (let x = 0; x <= STRIP_W; x += 32) g.line(x, 0, x, HEIGHT);
    for (let y = 0; y <= HEIGHT; y += 32) g.line(0, y, STRIP_W, y);
    for (let i = 0; i < COLUMNS; i++) {
      const x = i * COL_W;
      for (const panel of panels(layout)) {
        if (panel.small) {
          g.noStroke();
          g.fill(255, 0, 255);
          g.rect(x, panel.y, COL_W, panel.h);
        }
        g.noFill();
        g.stroke(255);
        g.strokeWeight(3);
        g.rect(x + 2, panel.y + 2, COL_W - 4, panel.h - 4);
      }
      label(g, layout, i, 255);
    }
  },
  // Dal nero al bianco in gradini di 32 px: uniformità e resa dei livelli bassi.
  gradient(g) {
    g.noStroke();
    const steps = HEIGHT / 32;
    for (let k = 0; k < steps; k++) {
      g.fill(Math.round((255 * k) / (steps - 1)));
      g.rect(0, k * 32, STRIP_W, 32);
    }
  },
  // Bianco pieno: uniformità tra pannelli da 4000 e 3000 nit.
  white(g) {
    g.background(255);
  },
};
