// Serves the static site. Listens on the loopback interface only.
// Hosted (publicUrl is set): also accepts the public address, and limits requests for each visitor.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { extname, join, normalize, sep } from 'node:path';
import { hostGuard, SECURITY_HEADERS, visitorLimiter } from './security.js';

const ROOT = fileURLToPath(new URL('../public', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' };

export const logger = (write = (l) => process.stdout.write(l + '\n')) => (level, message, extra = {}) => write(JSON.stringify({ time: new Date().toISOString(), level, message, ...extra }));

export function createApp({ port, log = logger(), publicUrl = null, perMinute = 6000 }) {
  const hostOk = hostGuard(port, publicUrl);
  // An office often shares one address, so the limit leaves room for a full classroom.
  const allow = visitorLimiter(perMinute, 60_000);

  const server = http.createServer(async (req, res) => {
    const id = randomUUID();
    const send = (status, body, headers = {}) => { res.writeHead(status, { 'X-Request-Id': id, ...SECURITY_HEADERS, ...headers }); res.end(req.method === 'HEAD' ? undefined : body); };
    try {
      if (req.url === '/health') return send(200, '{"ok":true}', { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      if (!hostOk(req)) { log('warn', 'rejected host', { id }); return send(421, 'Misdirected request'); }
      if (!allow((publicUrl && req.headers['cf-connecting-ip']) || req.socket.remoteAddress)) return send(429, 'Too many requests');
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, 'Method not allowed', { Allow: 'GET, HEAD' });
      let path;
      try { path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { return send(400, 'Bad request'); }
      if (path === '/') path = '/index.html';
      const file = normalize(join(ROOT, path));
      const type = TYPES[extname(file)];
      if (!file.startsWith(ROOT + sep) || !type || path.includes('\0')) return send(404, 'Not found');
      let body;
      try { body = await readFile(file); } catch { return send(404, 'Not found'); }
      const tag = `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`;
      const same = (req.headers['if-none-match'] ?? '').replace(/^W\//, '') === tag;
      return send(same ? 304 : 200, same ? undefined : body, { 'Content-Type': type, 'Cache-Control': 'no-cache', ETag: tag });
    } catch (e) {
      log('error', 'request failed', { id, error: e.message });
      if (!res.headersSent) send(500, 'Something went wrong');
      else res.end();
    }
  });
  return { server, close: () => new Promise((r) => { server.close(r); server.closeAllConnections(); }) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4600);
  if (!Number.isInteger(port) || port < 1024 || port > 65535) { console.error('PORT must be a number from 1024 to 65535.'); process.exit(1); }
  const log = logger();
  const publicUrl = process.env.LAB_URL || null;
  if (publicUrl && !/^https:\/\/[a-z0-9.-]+\/?$/i.test(publicUrl)) { console.error('LAB_URL must be an https address without a path.'); process.exit(1); }
  const app = createApp({ port, log, publicUrl });
  app.server.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} is already in use. Set another one with the PORT environment variable.` : `Could not start: ${e.message}`); process.exit(1); });
  app.server.listen(port, '127.0.0.1', () => {
    console.log(`DevOps by Doing is running at ${publicUrl ?? `http://localhost:${port}`}`);
    log('info', 'started', { port, ...(publicUrl ? { hosted: publicUrl } : {}) });
  });
  const stop = async () => { await app.close(); process.exit(0); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('unhandledRejection', (e) => log('error', 'unhandled rejection', { error: String(e?.message ?? e) }));
}
