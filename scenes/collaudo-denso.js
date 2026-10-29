// Scena di collaudo: sette fasce da 128 px, ognuna stressa il pannello in un modo diverso, tutte al singolo pixel.
// Dall'alto: scacchiera 1 px che si inverte (sfarfallio), righe 1 px RGBW che scorrono, rampe di grigio e
// dei tre primari, rumore colorato, diagonali in moto, moiré di cerchi, griglia 8 px con numeri di colonna.
// Una riga bianca scorre su tutta l'altezza; un bordo di 1 px segna ogni colonna.
const BAND = 128;
const RGBW = [[255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 255]];

export default {
  name: 'Collaudo denso',
  author: 'scultura-led',
  space: 'strip',
  metrics: [],
  params: { speed: { min: 0, max: 4, default: 1 } },
  setup(p) {
    p.textFont('monospace');
  },
  draw(p, ctx) {
    const { width: W, height: H } = ctx;
    const speed = ctx.params.speed;
    const f = Math.floor(ctx.time * 60 * speed);
    p.background(0);

    // 6. Moiré: due serie di cerchi concentrici sottili che si muovono una contro l'altra. Si disegna per
    // primo e si coprono le fasce vicine, così non serve ritagliare.
    p.noFill();
    p.strokeWeight(1);
    const cy = 5.5 * BAND;
    const swing = Math.sin(ctx.time * speed) * 120;
    for (let r = 2; r < 200; r += 3) {
      p.stroke(255, 0, 200);
      p.circle(W / 2 + swing, cy, r * 2);
      p.stroke(0, 255, 200);
      p.circle(W / 2 - swing, cy, r * 2);
    }
    p.noStroke();
    p.fill(0);
    p.rect(0, 0, W, 5 * BAND);
    p.rect(0, 6 * BAND, W, H - 6 * BAND);

    // 1. Scacchiera 1 px che si inverte a ogni fotogramma.
    p.loadPixels();
    const d = p.pixelDensity();
    const pw = W * d;
    const set = (x, y, r, g, b) => {
      for (let i = 0; i < d; i++) {
        for (let j = 0; j < d; j++) {
          const k = 4 * ((y * d + j) * pw + x * d + i);
          p.pixels[k] = r;
          p.pixels[k + 1] = g;
          p.pixels[k + 2] = b;
          p.pixels[k + 3] = 255;
        }
      }
    };
    for (let y = 0; y < BAND; y++) {
      for (let x = 0; x < W; x++) {
        const v = (x + y + f) % 2 ? 255 : 0;
        set(x, y, v, v, v);
      }
    }
    // 4. Rumore colorato, un colore casuale per pixel.
    for (let y = 3 * BAND; y < 4 * BAND; y++) {
      for (let x = 0; x < W; x++) set(x, y, Math.random() * 256, Math.random() * 256, Math.random() * 256);
    }
    p.updatePixels();

    // 2. Righe verticali di 1 px, rosso verde blu bianco, che scorrono.
    for (let x = 0; x < W; x++) {
      const [r, g, b] = RGBW[(x + Math.floor(f / 2)) % 4];
      p.fill(r, g, b);
      p.rect(x, BAND, 1, BAND);
    }

    // 3. Rampe orizzontali 0→255: grigio, rosso, verde, blu (32 px ciascuna).
    for (let x = 0; x < W; x++) {
      const v = Math.round((x / (W - 1)) * 255);
      [[v, v, v], [v, 0, 0], [0, v, 0], [0, 0, v]].forEach(([r, g, b], i) => {
        p.fill(r, g, b);
        p.rect(x, 2 * BAND + i * 32, 1, 32);
      });
    }

    // 5. Diagonali di 2 px in moto, colore che gira: ogni segmento copre esattamente l'altezza della fascia.
    p.push();
    p.colorMode(p.HSB, 360, 100, 100);
    p.strokeWeight(2);
    for (let x = -BAND; x < W; x += 6) {
      const xo = x + (f % 6);
      p.stroke(((xo * 2 + f) % 360 + 360) % 360, 100, 100);
      p.line(xo, 4 * BAND, xo + BAND, 5 * BAND);
    }
    p.pop();

    // 7. Griglia di 8 px con numero di colonna e contatore dei fotogrammi.
    const gy = 6 * BAND;
    p.stroke(70);
    p.strokeWeight(1);
    for (let x = 0; x <= W; x += 8) p.line(x + 0.5, gy, x + 0.5, H);
    for (let y = gy; y <= H; y += 8) p.line(0, y + 0.5, W, y + 0.5);
    p.noStroke();
    p.textAlign(p.CENTER, p.CENTER);
    for (let i = 0; i < 4; i++) {
      const { x, w } = ctx.column(i);
      p.fill(RGBW[i]);
      p.textSize(56);
      p.text(String(i + 1), x + w / 2, gy + 50);
      p.fill(255);
      p.textSize(12);
      p.text(String(f % 10000).padStart(4, '0'), x + w / 2, gy + 104);
    }

    // Bordo di 1 px per colonna (sopra tutto) e riga bianca che scorre su tutta l'altezza.
    p.noFill();
    p.stroke(255);
    for (let i = 0; i < 4; i++) {
      const { x, w, h } = ctx.column(i);
      p.rect(x + 0.5, 0.5, w - 1, h - 1);
    }
    p.stroke(255, 255, 0);
    const sy = (f * 2) % H;
    p.line(0, sy + 0.5, W, sy + 0.5);
  },
};
