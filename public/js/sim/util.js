// Leaf helpers shared by every tool. Nothing here imports the world, which keeps the module graph free of cycles.

// Filled by world.js. Tools use it to call each other.
export const COMMANDS = {};

// A running service keeps the port it started with. Edits to its configuration count after a restart or reload.
export function servicePort(w, s) { return s.state === 'active' && s.bound ? s.bound : configPort(w, s); }
export function readConfig(w, s) { s.bound = configPort(w, s); if (s.upstream) s.conf = w.fs.get(s.upstream.file)?.c ?? ''; }
export function configPort(w, s) {
  if (!s.portFrom) return s.port;
  const m = new RegExp(s.portFrom.re, 'm').exec(w.fs.get(s.portFrom.file)?.c ?? '');
  return m ? Number(m[1]) : s.port;
}

// Deterministic 40-hex-digit digest. Not cryptographic: it only has to look and behave like an object ID.
export function hash(str) {
  let out = '';
  for (let k = 0; k < 5; k++) {
    let h = 0x811c9dc5 ^ (k * 0x9e3779b1);
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
      h ^= h >>> 13;
    }
    h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
    h ^= h >>> 15;
    out += (h >>> 0).toString(16).padStart(8, '0');
  }
  return out;
}

export function table(rows, gap = 3) {
  if (!rows.length) return '';
  const w = rows[0].map((_, i) => Math.max(...rows.map((r) => String(r[i] ?? '').length)));
  return rows.map((r) => r.map((c, i) => (i === r.length - 1 ? String(c ?? '') : String(c ?? '').padEnd(w[i] + gap))).join('').trimEnd()).join('\n') + '\n';
}

export function human(n) {
  for (const [u, s] of [['G', 1e9], ['M', 1e6], ['K', 1e3]]) if (n >= s) return (n / s).toFixed(n / s < 10 ? 1 : 0) + u;
  return String(n);
}
