// The web server: security headers, refused requests, and nothing outside the public folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/index.js';

const PORT = 46231;
const app = createApp({ port: PORT, log: () => {} });
test.before(() => new Promise((r) => { app.server.listen(PORT, '127.0.0.1', r); }));
test.after(() => app.close());
const get = (path, headers = {}, method = 'GET') => new Promise((resolve, reject) => { const r = http.request({ host: '127.0.0.1', port: PORT, path, method, headers: { Host: `localhost:${PORT}`, ...headers } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b })); }); r.on('error', reject); r.end(); });

test('every answer carries strict security headers and no cookie', async () => {
  for (const [path, status] of [['/', 200], ['/js/main.js', 200], ['/nope', 404]]) {
    const a = await get(path);
    assert.equal(a.status, status);
    assert.match(a.headers['content-security-policy'], /default-src 'self'/);
    assert.doesNotMatch(a.headers['content-security-policy'], /unsafe/);
    assert.equal(a.headers['x-frame-options'], 'DENY');
    assert.equal(a.headers['x-content-type-options'], 'nosniff');
    assert.match(a.headers['strict-transport-security'], /max-age=31536000/);
    assert.equal(a.headers['set-cookie'], undefined);
  }
});
test('files outside the public folder are not served', async () => {
  for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/server/index.js', '/..%5cpackage.json', '/js', '/%00', '/js/nope.js']) assert.notEqual((await get(p)).status, 200, p);
  assert.equal((await get('/%')).status, 400);
});
test('an unknown Host is refused', async () => { assert.equal((await get('/', { Host: 'evil.example' })).status, 421); });
test('other methods are refused', async () => { assert.equal((await get('/', {}, 'POST')).status, 405); });
