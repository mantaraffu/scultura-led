import { html, render } from '#preact';
import { App } from './app.js';

render(html`<${App} />`, document.getElementById('app'));
