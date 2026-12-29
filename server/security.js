// Request guards and response headers.

// Accepts requests for this computer, and for the public address when the site is hosted. Refuses every other Host.
export function hostGuard(port, publicUrl) {
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (publicUrl) hosts.add(new URL(publicUrl).host.toLowerCase());
  return (req) => hosts.has(String(req.headers.host ?? '').toLowerCase());
}

export const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

// A limit for each visitor. The map is bounded, so many addresses cannot fill the memory.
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
