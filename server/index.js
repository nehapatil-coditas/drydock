// Static files plus the Real Mode bridge. Listens on the loopback interface only.
// Hosted (publicUrl is set): serves the static site to everyone, and Real Mode does not exist.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer } from 'ws';
import { createGuard, securityHeaders, rateLimiter, visitorLimiter } from './security.js';
import { Engine, WORKSHOPS } from './docker-engine.js';

const ROOT = fileURLToPath(new URL('../public', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };
const LIMITS = { sessions: 2, idleMs: 15 * 60_000, maxMs: 60 * 60_000, message: 16 * 1024 };

export const logger = (write = (l) => process.stdout.write(l + '\n')) => (level, message, extra = {}) => write(JSON.stringify({ time: new Date().toISOString(), level, message, ...extra }));

export function createApp({ port, engine = new Engine(), log = logger(), limits = LIMITS, publicUrl = null }) {
  const guard = createGuard(port, publicUrl);
  // An office often shares one address, so the hosted limit leaves room for a full classroom.
  const allowRequest = publicUrl ? visitorLimiter(limits.visitor ?? 6000, 60_000) : rateLimiter(1200, 60_000);
  const allowSession = rateLimiter(12, 60_000);
  const sessions = new Set();
  let opening = 0;

  const server = http.createServer(async (req, res) => {
    const id = randomUUID();
    const send = (status, body, headers = {}) => { res.writeHead(status, { 'X-Request-Id': id, ...securityHeaders(headers.path ?? ''), ...headers.set }); res.end(req.method === 'HEAD' ? undefined : body); };
    try {
      if (req.url === '/health') return send(200, '{"ok":true}', { set: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      if (!guard.hostOk(req)) { log('warn', 'rejected host', { id }); return send(421, 'Misdirected request'); }
      if (!allowRequest(req.headers['cf-connecting-ip'] ?? req.socket.remoteAddress)) return send(429, 'Too many requests');
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed', { set: { Allow: 'GET, HEAD' } });
      let path;
      try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { return send(400, 'Bad request'); }
      if (path === '/api/real/status') {
        if (publicUrl) return send(200, '{"hosted":true}', { set: { 'Content-Type': 'application/json' } });
        if (!guard.apiOk(req)) { log('warn', 'rejected api request', { id }); return send(403, 'Forbidden'); }
        return send(200, JSON.stringify(await engine.status()), { set: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
      }
      if (path === '/') path = '/index.html';
      const file = normalize(join(ROOT, path));
      const type = TYPES[extname(file)];
      if (!file.startsWith(ROOT + sep) || !type || path.includes('\0')) return send(404, 'Not found');
      let body;
      try { body = await readFile(file); } catch { return send(404, 'Not found'); }
      const tag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`;
      const same = (req.headers['if-none-match'] ?? '').replace(/^W\//, '') === tag;
      return send(same ? 304 : 200, same ? undefined : body, { path, set: { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: tag, ...(type.startsWith('text/html') && !publicUrl ? { 'Set-Cookie': guard.cookie } : {}) } });
    } catch (e) {
      log('error', 'request failed', { id, error: e.message });
      if (!res.headersSent) send(500, 'Something went wrong');
      else res.end();
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: limits.message });
  server.on('upgrade', (req, socket, head) => {
    const deny = (code, text) => { log('warn', 'rejected real mode connection', { reason: text }); socket.end(`HTTP/1.1 ${code} ${text}\r\nConnection: close\r\n\r\n`); };
    socket.on('error', () => socket.destroy());
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return deny(400, 'Bad Request'); }
    if (publicUrl || url.pathname !== '/api/real') return deny(404, 'Not Found');
    if (!guard.socketOk(req)) return deny(403, 'Forbidden');
    const workshop = url.searchParams.get('workshop');
    if (!WORKSHOPS.includes(workshop)) return deny(400, 'Bad Request');
    if (sessions.size + opening >= limits.sessions || !allowSession()) return deny(429, 'Too Many Requests');
    opening++;
    return wss.handleUpgrade(req, socket, head, (ws) => { startSession(ws, workshop).catch((e) => { log('error', 'session failed', { error: e.message }); tell(ws, { t: 'end', reason: 'The container could not be started. Check that Docker is running and the image is built.' }); ws.close(); }).finally(() => { opening--; }); });
  });

  const tell = (ws, m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)); };

  async function startSession(ws, workshop) {
    const id = randomUUID();
    let closed = false;
    const early = [];
    let handle = (d) => { if (early.length < 50) early.push(d); };
    ws.on('message', (d, bin) => { if (!bin) handle(d); });
    ws.on('error', () => ws.terminate());
    ws.on('close', () => { closed = true; });
    if (!engine.socketPath) await engine.status();
    const { id: cid, stream } = await engine.open(workshop);
    const s = { end: null };
    let idle;
    let checking = false;
    const end = async (reason) => {
      if (!sessions.delete(s)) return;
      clearTimeout(idle);
      clearTimeout(max);
      stream.destroy();
      tell(ws, { t: 'end', reason });
      ws.close();
      await engine.remove(cid);
      log('info', 'session ended', { session: id, reason });
    };
    s.end = end;
    sessions.add(s);
    const max = setTimeout(() => end('The one hour limit was reached.'), limits.maxMs);
    const touch = () => { clearTimeout(idle); idle = setTimeout(() => end('Closed after 15 minutes without input.'), limits.idleMs); };
    touch();
    log('info', 'session started', { session: id, workshop });
    stream.on('data', (d) => { if (ws.readyState !== ws.OPEN) return; ws.send(d, { binary: true }); if (ws.bufferedAmount > 1_000_000) { stream.pause(); setTimeout(() => stream.resume(), 100); } });
    stream.on('close', () => end('The shell exited.'));
    stream.on('error', () => end('The connection to the container was lost.'));
    ws.on('close', () => end('The page was closed.'));
    handle = async (d) => {
      let m;
      try { m = JSON.parse(d.toString()); } catch { return; }
      if (m?.t === 'i' && typeof m.d === 'string' && m.d.length <= 8192) { touch(); if (!stream.destroyed) stream.write(m.d); }
      else if (m?.t === 'r' && Number.isInteger(m.c) && Number.isInteger(m.r) && m.c >= 10 && m.c <= 400 && m.r >= 4 && m.r <= 200) engine.resize(cid, m.c, m.r).catch(() => {});
      else if (m?.t === 'check' && workshop !== 'shell' && !checking) {
        checking = true;
        touch();
        try { tell(ws, { t: 'check', ...(await engine.check(cid, workshop)) }); } catch (e) { log('error', 'check failed', { session: id, error: e.message }); tell(ws, { t: 'check', ok: false, text: 'The check could not run. Try again.' }); } finally { checking = false; }
      }
    };
    if (closed) { await end('The page was closed.'); return; }
    tell(ws, { t: 'ready' });
    early.forEach((d) => handle(d));
  }

  return { server, sessions, guard, close: async () => { await Promise.all([...sessions].map((s) => s.end('The server is shutting down.'))); wss.close(); await new Promise((r) => { server.close(r); server.closeAllConnections(); }); } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4600);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) { console.error('PORT must be a number from 1024 to 65535.'); process.exit(1); }
  const log = logger();
  const publicUrl = process.env.LAB_URL || null;
  if (publicUrl && !/^https:\/\/[a-z0-9.-]+\/?$/i.test(publicUrl)) { console.error('LAB_URL must be an https address without a path.'); process.exit(1); }
  const engine = new Engine(port);
  const app = createApp({ port, engine, log, publicUrl });
  app.server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set another one with the PORT environment variable.` : `Could not start: ${e.message}`); process.exit(1); });
  app.server.listen(port, '127.0.0.1', async () => {
    console.log(`Drydock is running at ${publicUrl ?? `http://localhost:${port}`}`);
    if (publicUrl) { log('info', 'started', { port, hosted: publicUrl }); return; }
    const st = await engine.status();
    if (st.engine) await engine.sweep().catch((e) => log('warn', 'sweep failed', { error: e.message }));
    log('info', 'started', { port, realMode: st.engine && st.image });
  });
  const stop = async () => { await app.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('unhandledRejection', (e) => log('error', 'unhandled rejection', { error: String(e?.message ?? e) }));
}
