// Request guards for the local server. Real Mode starts containers, so nothing but this site may reach it.
import { randomBytes, timingSafeEqual } from 'node:crypto';

const COOKIE = 'drydock_session';

// publicUrl is set when the site is hosted. Its host is then accepted next to the local ones.
export function createGuard(port, publicUrl) {
  const token = randomBytes(32).toString('hex');
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (publicUrl) hosts.add(new URL(publicUrl).host.toLowerCase());

  const hostOk = (req) => hosts.has(String(req.headers.host ?? '').toLowerCase());
  // A Host check alone defeats DNS rebinding. The Origin check defeats cross-site WebSockets.
  const originOk = (req) => { const o = req.headers.origin; return typeof o === 'string' && hosts.has(o.replace(/^http:\/\//, '')) && o.startsWith('http://'); };
  const tokenOk = (req) => {
    const m = /(?:^|;\s*)drydock_session=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie ?? '');
    return !!m && timingSafeEqual(Buffer.from(m[1]), Buffer.from(token));
  };
  return {
    hostOk,
    apiOk: (req) => hostOk(req) && tokenOk(req),
    socketOk: (req) => hostOk(req) && originOk(req) && tokenOk(req),
    cookie: `${COOKIE}=${token}; HttpOnly; SameSite=Strict; Path=/`,
  };
}

export function securityHeaders(path) {
  // xterm.js injects <style> elements at run time, so only its page relaxes style-src. Scripts stay strict everywhere.
  const style = path === '/real.html' ? "'self' 'unsafe-inline'" : "'self'";
  return {
    'Content-Security-Policy': `default-src 'self'; script-src 'self'; style-src ${style}; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Resource-Policy': 'same-origin',
  };
}

export function rateLimiter(max, windowMs, now = Date.now) {
  let hits = [];
  return () => {
    const t = now();
    hits = hits.filter((h) => t - h < windowMs);
    if (hits.length >= max) return false;
    hits.push(t);
    return true;
  };
}

// A limit for each visitor, for the hosted site. The map is bounded, so many addresses cannot fill the memory.
export function visitorLimiter(max, windowMs, now = Date.now, most = 20_000) {
  const seen = new Map();
  return (who) => {
    const t = now();
    let v = seen.get(who);
    if (!v || t - v.start >= windowMs) {
      if (seen.size >= most) for (const [k, x] of seen) if (t - x.start >= windowMs) seen.delete(k);
      if (seen.size >= most) seen.clear();
      v = { start: t, n: 0 };
      seen.set(who, v);
    }
    return ++v.n <= max;
  };
}
