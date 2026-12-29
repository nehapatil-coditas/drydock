// The hosted site: public address, health check, and limits for each visitor.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../server/index.js';
import { visitorLimiter } from '../server/security.js';

const PORT = 46236;
const HOST = 'devops-by-doing.coditas.app';
const app = createApp({ port: PORT, log: () => {}, publicUrl: `https://${HOST}`, perMinute: 30 });
test.before(() => new Promise((r) => { app.server.listen(PORT, '127.0.0.1', r); }));
test.after(() => app.close());
const get = (path, headers = {}) => new Promise((resolve, reject) => { http.get({ host: '127.0.0.1', port: PORT, path, headers: { Host: HOST, ...headers } }, (res) => { let body = ''; res.on('data', (d) => { body += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body })); }).on('error', reject); });

test('the public address works, others are still refused, and no cookie is set', async () => {
  const r = await get('/');
  assert.equal(r.status, 200);
  assert.equal(r.headers['set-cookie'], undefined);
  assert.match(r.headers['content-security-policy'], /default-src 'self'/);
  assert.equal((await get('/', { Host: 'evil.example' })).status, 421);
});
test('the health check answers whatever the Host is', async () => {
  const r = await get('/health', { Host: '10.0.0.5:4600' });
  assert.deepEqual([r.status, r.body], [200, '{"ok":true}']);
});
test('a client that is not behind the proxy cannot pick its own address', async () => {
  const own = createApp({ port: PORT + 1, log: () => {}, perMinute: 1 });
  await new Promise((r) => { own.server.listen(PORT + 1, '127.0.0.1', r); });
  const from = (ip) => fetch(`http://127.0.0.1:${PORT + 1}/icon.svg`, { headers: { 'cf-connecting-ip': ip } });
  assert.deepEqual([(await from('192.0.2.1')).status, (await from('192.0.2.2')).status], [200, 429]);
  await own.close();
});
test('an unchanged file is not sent twice', async () => {
  const a = await get('/css/app.css', { 'cf-connecting-ip': '192.0.2.9' });
  const b = await get('/css/app.css', { 'cf-connecting-ip': '192.0.2.9', 'If-None-Match': a.headers.etag });
  assert.deepEqual([b.status, b.body], [304, '']);
});
test('one busy visitor does not block the others', async () => {
  const from = (ip) => get('/icon.svg', { 'cf-connecting-ip': ip });
  let last;
  for (let i = 0; i < 31; i++) last = await from('192.0.2.1');
  assert.equal(last.status, 429);
  assert.equal((await from('192.0.2.2')).status, 200);
});
test('the visitor list stays bounded and the limit resets', () => {
  let t = 0;
  const ok = visitorLimiter(1, 100, () => t, 3);
  assert.ok(ok('a') && !ok('a') && ok('b') && ok('c') && ok('d'));
  t = 200;
  assert.ok(ok('d'));
});
