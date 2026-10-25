import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canReadInternals, isRendererRequest } from '../server/app.js';
import { withPanelApp, SCENE } from './helpers/panel-app.js';

test('pannello nel server: stato completo solo con la sessione', async () => {
  await withPanelApp({ scenes: { 'a.js': SCENE } }, async ({ call, login }) => {
    assert.equal((await call('GET', '/api/panel/state')).status, 401);
    const cookie = await login();
    const { status, json } = await call('GET', '/api/panel/state', { cookie });
    assert.equal(status, 200);
    for (const k of ['generatedAt', 'opera', 'today', 'schedule', 'playlist', 'scenes', 'renderer', 'thumbnailAt', 'vx400', 'soft', 'supervisor', 'sources', 'events']) {
      assert.ok(k in json, k);
    }
    assert.equal(json.opera.on, true);
    assert.equal(json.today.program, 'Normale');
    assert.equal(json.schedule.config.default, 'Normale');
    assert.deepEqual(json.scenes.map((s) => s.file), ['a.js']);
    assert.equal(json.playlist.status.scene, 'a.js');
  });
});

test('canReadInternals: da questo computer sì; da fuori solo con una sessione valida', () => {
  const sessions = { check: (t) => (t === 'buona' ? 'k' : null) };
  const req = (address, cookie) => ({ socket: { remoteAddress: address }, headers: cookie ? { cookie } : {} });
  assert.equal(canReadInternals(req('127.0.0.1'), sessions), true);
  assert.equal(canReadInternals(req('::1'), sessions), true);
  assert.equal(canReadInternals(req('192.168.1.20'), sessions), false);
  assert.equal(canReadInternals(req('192.168.1.20', 'scultura_session=buona'), sessions), true);
  assert.equal(canReadInternals(req('192.168.1.20', 'scultura_session=altra'), sessions), false);
});

test('dietro un proxy (intestazioni inoltrate) non vale la fiducia locale', () => {
  const sessions = { check: (t) => (t === 'buona' ? 'k' : null) };
  const req = (headers) => ({ socket: { remoteAddress: '127.0.0.1' }, headers });
  assert.equal(canReadInternals(req({ 'x-forwarded-for': '203.0.113.9' }), sessions), false);
  assert.equal(canReadInternals(req({ 'cf-connecting-ip': '203.0.113.9' }), sessions), false);
  assert.equal(canReadInternals(req({ 'x-forwarded-for': '203.0.113.9', cookie: 'scultura_session=buona' }), sessions), true);
  assert.equal(isRendererRequest({ ...req({ forwarded: 'for=1.2.3.4' }), url: '/ws?role=renderer' }), false);
  assert.equal(isRendererRequest({ ...req({ host: 'x' }), url: '/ws?role=renderer' }), true);
});
