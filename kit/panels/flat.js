import { html } from '#preact';
import { COL_W, STRIP_W, faceRect } from '#shared/layout.js';

export function FlatPanel({ space = 'strip', layout, containerRef }) {
  const width = space === 'panorama' ? layout.panoramaWidth : STRIP_W;
  const faces = [0, 1, 2, 3].map((i) => {
    const rect = faceRect(layout, space, i);
    return { i, left: (rect.x / width) * 100, width: (rect.w / width) * 100 };
  });
  return html`<div class="flat">
    <div class="stage-wrap" ref=${containerRef} aria-label="Tela della scena"></div>
    <div class=${`flat-overlay ${space}`} aria-hidden="true">
      ${faces.map((f) => html`<div key=${f.i} class="face" style=${`left:${f.left}%;width:${f.width}%`}>
        <span>Faccia ${f.i + 1}</span>
      </div>`)}
    </div>
    ${space === 'panorama' ? html`<div class="crops">
      ${faces.map((f) => html`<div key=${f.i} class="crop"><span>Faccia ${f.i + 1}</span>
        <small>${COL_W}×896 come la vede l'opera</small></div>`)}
    </div>` : null}
  </div>`;
}
