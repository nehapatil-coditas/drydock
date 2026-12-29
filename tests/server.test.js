// Security behaviour of the local server, with a fake container engine.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import WebSocket from 'ws';
import { createApp } from '../server/index.js';
import { containerSpec } from '../server/docker-engine.js';

const PORT = 46231;
const calls = { opened: [], removed: [] };
const engine = {
  socketPath: 'fake',
  status: async () => ({ engine: true, image: true }),
  open: async (w) => { calls.opened.push(w); const stream = new PassThrough(); return { id: `c${calls.opened.length}`, stream }; },
  resize: async () => {},
  check: async () => ({ ok: true, text: 'Passed' }),
  remove: async (id) => { calls.removed.push(id); },
};
const logs = [];
const app = createApp({ port: PORT, engine, log: (level, message, x) => logs.push({ level, message, ...x }) });
test.before(() => new Promise((r) => { app.server.listen(PORT, '127.0.0.1', r); }));
test.after(() => app.close());

const get = (path, headers = {}, method = 'GET') => new Promise((resolve, reject) => { const r = http.request({ host: '127.0.0.1', port: PORT, path, method, headers: { Host: `localhost:${PORT}`, ...headers } }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: b })); }); r.on('error', reject); r.end(); });
const cookie = async () => (await get('/')).headers['set-cookie'][0];
const connect = (headers, q = 'workshop=shell') => new Promise((resolve) => { const ws = new WebSocket(`ws://localhost:${PORT}/api/real?${q}`, { headers }); ws.on('open', () => resolve({ ws })); ws.on('unexpected-response', (_, res) => resolve({ status: res.statusCode })); ws.on('error', () => {}); });

test('pages carry strict security headers, and only Real Mode relaxes styles', async () => {
  const a = await get('/');
  assert.equal(a.status, 200);
  assert.match(a.headers['content-security-policy'], /default-src 'self'/);
  assert.doesNotMatch(a.headers['content-security-policy'], /unsafe/);
  assert.equal(a.headers['x-frame-options'], 'DENY');
  assert.equal(a.headers['x-content-type-options'], 'nosniff');
  assert.match(a.headers['strict-transport-security'], /max-age=31536000/);
  const csp = (await get('/real.html')).headers['content-security-policy'];
  assert.match(csp, /style-src 'self' 'unsafe-inline'/);
  assert.match(csp, /script-src 'self';/);
  assert.match(a.headers['set-cookie'][0], /HttpOnly; SameSite=Strict/);
});
test('files outside the public folder are not served', async () => {
  for (const p of ['/../package.json', '/..%2fpackage.json', '/%2e%2e/server/index.js', '/..%5cpackage.json', '/js', '/%00', '/js/nope.js']) assert.notEqual((await get(p)).status, 200, p);
  assert.equal((await get('/%')).status, 400);
});
test('an unknown Host is refused, which defeats DNS rebinding', async () => { assert.equal((await get('/', { Host: 'evil.example' })).status, 421); });
test('other methods are refused', async () => { assert.equal((await get('/', {}, 'POST')).status, 405); });
test('the API needs the session cookie', async () => {
  assert.equal((await get('/api/real/status')).status, 403);
  assert.equal((await get('/api/real/status', { Cookie: `drydock_session=${'0'.repeat(64)}` })).status, 403);
  assert.equal((await get('/api/real/status', { Cookie: (await cookie()).split(';')[0] })).status, 200);
});
test('Real Mode refuses foreign origins, missing cookies and unknown workshops', async () => {
  const c = (await cookie()).split(';')[0];
  const ok = `http://localhost:${PORT}`;
  assert.equal((await connect({ Cookie: c, Origin: 'https://evil.example' })).status, 403);
  assert.equal((await connect({ Cookie: c })).status, 403);
  assert.equal((await connect({ Origin: ok })).status, 403);
  assert.equal((await connect({ Cookie: c, Origin: ok }, 'workshop=../../x')).status, 400);
  assert.equal(calls.opened.length, 0);
});
test('sessions are capped and their containers are removed on disconnect', async () => {
  const h = { Cookie: (await cookie()).split(';')[0], Origin: `http://localhost:${PORT}` };
  const a = await connect(h, 'workshop=runaway');
  const b = await connect(h);
  assert.ok(a.ws && b.ws);
  assert.equal((await connect(h)).status, 429);
  const reply = new Promise((r) => { a.ws.on('message', (d, bin) => { if (!bin) { const m = JSON.parse(d); if (m.t === 'check') r(m); } }); });
  a.ws.send('not json');
  a.ws.send(JSON.stringify({ t: 'check' }));
  assert.equal((await reply).ok, true);
  a.ws.close();
  b.ws.close();
  for (let i = 0; i < 50 && calls.removed.length < 2; i++) await new Promise((r) => { setTimeout(r, 20); });
  assert.deepEqual(calls.removed.sort(), ['c1', 'c2']);
});
test('containers are created with no network, no privileges and hard limits', () => {
  const s = containerSpec('shell');
  const h = s.HostConfig;
  assert.equal(h.NetworkMode, 'none');
  assert.deepEqual(h.CapDrop, ['ALL']);
  assert.deepEqual(h.SecurityOpt, ['no-new-privileges']);
  assert.ok(h.ReadonlyRootfs && h.PidsLimit <= 128 && h.Memory <= 268435456 && h.NanoCpus <= 1e9);
  assert.equal(s.User, '10001:10001');
  assert.ok(!h.Binds && !h.Privileged && !h.Mounts);
  assert.throws(() => containerSpec('constructor'));
});
test('logs never contain the session token', async () => { const t = /=([0-9a-f]{64})/.exec(await cookie())[1]; assert.ok(!JSON.stringify(logs).includes(t)); });
