// The four ways the AWS CLI prints an answer: json, text, table and yaml. Ported from its own rules, so the columns match.
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const plain = (x) => x === null || typeof x !== 'object';
const show = (x) => (x == null ? 'None' : x === true ? 'True' : x === false ? 'False' : String(x));
const sorted = (o) => Object.keys(o).sort();

// ---- text: tab separated, keys in alphabetical order, nested parts on lines of their own

function toText(x, id, keys, out) {
  if (plain(x)) { out.push(show(x)); return; }
  if (isObj(x)) {
    const flat = keys ?? sorted(x).filter((k) => plain(x[k]));
    if (flat.length) out.push([...(id ? [id.toUpperCase()] : []), ...flat.map((k) => (Object.hasOwn(x, k) ? show(x[k]) : ''))].join('\t'));
    for (const k of sorted(x).filter((y) => !flat.includes(y))) toText(x[k], k, null, out);
    return;
  }
  if (!x.length) return;
  const row = (a) => { if (id) for (const y of a) out.push(`${id.toUpperCase()}\t${show(y)}`); else out.push(a.map(show).join('\t')); };
  if (x.some(isObj)) { const all = [...new Set(x.filter(isObj).flatMap((o) => Object.keys(o).filter((k) => plain(o[k]))))].sort(); for (const y of x) toText(y, id, all, out); }
  else if (x.some(Array.isArray)) { const flat = x.filter(plain); if (flat.length) row(flat); for (const y of x.filter(Array.isArray)) toText(y, id, null, out); }
  else row(x);
}

// ---- table: one box for each level

const WIDTH = 80;
const round = (n) => { const f = Math.floor(n); return n - f === 0.5 ? f + (f % 2) : Math.round(n); }; // to the even number, like Python
const middle = (s, len, left) => { const l = `${left}${' '.repeat(Math.max(0, Math.floor(len / 2) - Math.floor(s.length / 2) - 1))}${s}`; return `${l.padEnd(len - 1)}|`; };
const cell = (s, len, left) => `${`${left}${len - (left.length + 3 + s.length) >= 0 ? '  ' : ''}${s}`.padEnd(len - 1)}|`;

function sections(title, data, level, out) {
  if (data === null || data === '' || data === false || data === 0 || (typeof data === 'object' && !Object.keys(data).length)) return;
  if (title !== null) out.push({ title, level, head: null, rows: [] });
  const add = (r) => { const s = out.at(-1); const want = (s.head ?? s.rows[0] ?? r).length; if (r.length !== want) throw new Error(`Row should have ${want} elements, instead it has ${r.length}`); s.rows.push(r.map(show)); };
  const split = (os) => { const keys = (f) => [...new Set(os.flatMap((o) => Object.keys(o).filter((k) => f(o[k]))))].sort(); return [keys(plain), keys((v) => !plain(v))]; };
  if (Array.isArray(data)) {
    if (isObj(data[0])) {
      const os = data.filter(isObj);
      const [head, more] = split(os);
      os.forEach((o, i) => {
        if (i && more.length) out.push({ title, level, head: null, rows: [] });
        if (!i || more.length) out.at(-1).head = head;
        add(head.map((k) => (Object.hasOwn(o, k) ? o[k] : '')));
        for (const k of more) if (Object.hasOwn(o, k)) sections(k, o[k], level + 1, out);
      });
    } else for (const x of data) { if (plain(x)) add([x]); else if (Array.isArray(x) && x.every(plain)) add(x); else sections(null, x, 0, out); }
  } else if (isObj(data)) {
    const [head, more] = split([data]);
    if (head.length === 1) add([head[0], data[head[0]]]);
    else if (head.length) { out.at(-1).head = head; add(head.map((k) => data[k])); }
    for (const k of more) sections(k, data[k], level + 1, out);
  }
}
const longest = (s) => { const rows = [...(s.head ? [s.head] : []), ...s.rows]; return Array.from({ length: Math.max(0, ...rows.map((r) => r.length)) }, (_, i) => Math.max(0, ...rows.map((r) => (r[i] ?? '').length))); };
const total = (s) => Math.max(s.title ? s.title.length + 2 : 0, longest(s).reduce((n, x) => n + x + 4, 0) + 2) + 2 * s.level;
function widths(s, max) {
  const raw = longest(s).map((x) => x + 4);
  if (!raw.length) return raw;
  const scale = max / raw.reduce((a, b) => a + b, 0);
  const w = raw.map((x) => round(scale * x));
  let off = w.reduce((a, b) => a + b, 0) - max;
  while (off) for (const i of off < 0 ? [...w.keys()].reverse() : [...w.keys()]) { if (!off) break; const d = off > 0 ? -1 : 1; w[i] += d; off += d; }
  return w;
}
function toTable(title, data) {
  let all = [];
  sections(title, data, 0, all);
  if (!all.length) return '';
  let max = Math.max(...all.map(total));
  if (max > WIDTH) { all = all.map((s) => (s.rows.length === 1 && s.head ? { ...s, head: null, rows: s.head.map((h, i) => [h, s.rows[0][i]]) } : s)); max = Math.max(...all.map(total)); }
  const out = ['-'.repeat(max)];
  for (const s of all) {
    const w = max - 2 * s.level;
    const put = (t) => out.push('|'.repeat(s.level) + t + '|'.repeat(s.level));
    const cols = widths(s, w);
    const line = () => put(cols.map((n, i) => (i ? `${'-'.repeat(n - 1)}+` : `+${'-'.repeat(n - 2)}+`)).join(''));
    if (s.title) { put(middle(s.title, w, '|')); if (!s.head && !s.rows.length) put(`+${'-'.repeat(w - 2)}+`); }
    if (s.head) { line(); put(s.head.map((h, i) => middle(h, cols[i], i ? '' : '|')).join('')); }
    if (s.rows.length && cols.length) { line(); for (const r of s.rows) put(r.map((c, i) => cell(c, cols[i], i ? '' : '|')).join('')); line(); }
  }
  return out.join('\n');
}

// ---- yaml

const scalar = (x) => {
  if (x === null) return 'null';
  if (typeof x !== 'string') return String(x);
  if (/[\n\t]/.test(x)) return JSON.stringify(x);
  return x === '' || /^[\s\-?:,[\]{}#&*!|>'"%@`]|: |:$| #|\s$|^(true|false|null|yes|no|on|off|~|=|<<)$|^[-+]?(\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(e[-+]?\d+)?$|^\d{4}-\d\d?-\d\d?/i.test(x) && !/^-[^\s-]/.test(x) ? `'${x.replace(/'/g, "''")}'` : x;
};
function toYaml(x, pad = '') {
  if (plain(x)) return [`${pad}${scalar(x)}`];
  if (!Object.keys(x).length) return [`${pad}${Array.isArray(x) ? '[]' : '{}'}`];
  if (Array.isArray(x)) return x.flatMap((y) => { const [first, ...rest] = toYaml(y, `${pad}  `); return [`${pad}- ${first.slice(pad.length + 2)}`, ...rest]; });
  return sorted(x).flatMap((k) => { const v = x[k]; return plain(v) || !Object.keys(v).length ? [`${pad}${scalar(k)}: ${toYaml(v)[0]}`] : [`${pad}${scalar(k)}:`, ...toYaml(v, Array.isArray(v) ? pad : `${pad}  `)]; });
}

export const FORMATS = ['json', 'text', 'table', 'yaml', 'yaml-stream', 'off'];
// title is the name of the operation. A silent operation has an empty answer and prints nothing.
export function format(kind, title, data) {
  if (kind === 'off' || (isObj(data) && !Object.keys(data).length)) return '';
  if (kind === 'text') { const out = []; toText(data, null, null, out); return out.join('\n'); }
  if (kind === 'table') return toTable(title, data);
  if (kind === 'yaml') return toYaml(data).join('\n');
  if (kind === 'yaml-stream') return toYaml([data]).join('\n');
  return JSON.stringify(data, null, 4);
}
