import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withPanelApp } from './helpers/panel-app.js';

test('pagine del pannello: / e /panel portano a /panel/; HTML con import map; Preact servito da node_modules', async () => {
  await withPanelApp({}, async ({ port }) => {
    for (const path of ['/', '/panel']) {
      const res = await fetch(`http://127.0.0.1:${port}${path}`, { redirect: 'manual' });
      assert.equal(res.status, 302, path);
      assert.equal(res.headers.get('location'), '/panel/', path);
    }
    const page = await fetch(`http://127.0.0.1:${port}/panel/`);
    assert.equal(page.status, 200);
    assert.match(page.headers.get('content-type'), /text\/html/);
    const body = await page.text();
    assert.match(body, /"#preact": "\/vendor\/htm\/standalone\.module\.js"/);
    assert.match(body, /<script type="module" src=".\/main.js">/);
    for (const path of ['/vendor/htm/standalone.module.js', '/panel/main.js', '/panel/app.js', '/panel/tabs/orari.js', '/panel/style.css']) {
      const res = await fetch(`http://127.0.0.1:${port}${path}`);
      assert.equal(res.status, 200, path);
    }
    assert.equal((await fetch(`http://127.0.0.1:${port}/panel/../config/metrics.json`)).status, 404);
  });
});
