// The Terraform language: parser, functions, evaluation and fmt. Error texts follow terraform 1.14.
import { box, distance } from './guard.js';
import { CmdError } from './vfs.js';

export const UNKNOWN = '(known after apply)';
const hasUnknown = (v) => v === UNKNOWN || (v && typeof v === 'object' && Object.values(v).some(hasUnknown));

// ---- problems ---------------------------------------------------------------------------------

// Text wraps like in a terminal of 80 columns. Indented lines stay as they are.
export const wrap = (s, n = 77) => s.split('\n').map((l) => {
  if (/^\s/.test(l)) return l;
  const rows = [''];
  for (const x of l.split(' ')) { const last = rows.at(-1); if (last && last.length + x.length + 1 > n) rows.push(x); else rows[rows.length - 1] = last ? `${last} ${x}` : x; }
  return rows.join('\n');
}).join('\n');
const place = (p) => {
  const rows = [];
  for (let n = p.from ?? p.ln; n <= (p.to ?? p.ln); n++) if (p.rows[n - 1] != null) rows.push(`${String(n).padStart(4)}: ${p.rows[n - 1]}`);
  return `${p.with ? `  with ${p.with},\n` : ''}  on ${p.file} line ${p.ln}${p.ctx ? `, in ${p.ctx}` : ''}:\n${rows.join('\n')}${p.note ? `\n    ├────────────────\n${p.note.map((x) => `    │ ${x}`).join('\n')}` : ''}\n\n`;
};
export const diag = (title, text = '', pos = null, kind = 'Error') => box(kind, title, (pos ? place(pos) : '') + wrap(text));
export class TfError extends CmdError {
  constructor(diags) { super(diags.join('\n'), 1); this.raw = true; this.diags = diags; }
}
export const die = (title, text, pos) => { throw new TfError([diag(title, text, pos)]); };
export const near = (name, all) => all.find((x) => distance(name, x) < 3 && x !== name);
export const maybe = (name, all, or = '') => { const x = near(name, all); return x ? ` Did you mean "${x}"?` : or; };

// ---- parser -----------------------------------------------------------------------------------

const OPS = [['||'], ['&&'], ['==', '!='], ['>=', '<=', '>', '<'], ['+', '-'], ['*', '/', '%']];

export function parseHcl(src, file = 'main.tf') {
  src = src.replace(/\r/g, '');
  const rows = src.split('\n');
  let i = 0;
  let ctx = '';
  const line = (at = i) => { let n = 1; for (let k = src.indexOf('\n'); k >= 0 && k < at; k = src.indexOf('\n', k + 1)) n++; return n; };
  const pos = (ln = line(), more = {}) => ({ file, rows, ln, ctx, ...more });
  const stop = (title, text, p = pos()) => die(title, text, p);
  const ws = (nl = true) => { for (;;) { if (/[ \t]/.test(src[i] ?? '') || (nl && src[i] === '\n')) i++; else if (src[i] === '#' || src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; } else if (src.startsWith('/*', i)) { const e = src.indexOf('*/', i); i = e < 0 ? src.length : e + 2; } else return; } };
  const ident = () => { const m = /^[A-Za-z_][\w-]*/.exec(src.slice(i, i + 200)); if (!m) return null; i += m[0].length; return m[0]; };
  const tmpl = (parts) => (parts.every((p) => p.k === 'lit') ? { k: 'lit', v: parts.map((p) => p.v).join('') } : { k: 'tmpl', parts });
  const hole = () => { const at = line(); i += 2; const e = expr(); ws(); if (src[i] !== '}') stop('Unclosed template interpolation sequence', 'There is no closing brace for this interpolation sequence before the end of the quoted template. This might be caused by incorrect nesting inside the given expression.', pos(at)); i++; return e; };
  const str = () => {
    const at = line();
    i++;
    const parts = [];
    let t = '';
    while (src[i] !== '"') {
      if (i >= src.length || src[i] === '\n') {
        const p = pos(at, { to: at + 1 });
        throw new TfError([diag('Invalid multi-line string', 'Quoted strings may not be split over multiple lines. To produce a multi-line string, either use the \\n escape to represent a newline character or use the "heredoc" multi-line template syntax.', p), diag('Unterminated template string', 'No closing marker was found for the string.', p)]);
      }
      if (src.startsWith('$${', i)) { t += '${'; i += 3; continue; }
      if (src.startsWith('${', i)) { if (t) parts.push({ k: 'lit', v: t }); t = ''; parts.push(hole()); continue; }
      if (src[i] === '\\') { t += { n: '\n', t: '\t' }[src[i + 1]] ?? src[i + 1]; i += 2; continue; }
      t += src[i++];
    }
    i++;
    if (t || !parts.length) parts.push({ k: 'lit', v: t });
    return tmpl(parts);
  };
  const heredoc = () => {
    const at = line();
    const m = /^<<(-?)(\w+)[ \t]*\n/.exec(src.slice(i)) ?? stop('Invalid expression', 'Expected the start of an expression, but found an invalid expression token.');
    i += m[0].length;
    const end = new RegExp(`^[ \\t]*${m[2]}[ \\t]*$`, 'm').exec(src.slice(i)) ?? stop('Unterminated template string', 'No closing marker was found for the string.', pos(at));
    let text = src.slice(i, i + end.index);
    if (m[1]) { const pad = Math.min(...text.split('\n').filter((l) => l.trim()).map((l) => /^\s*/.exec(l)[0].length), 99); text = text.split('\n').map((l) => l.slice(pad)).join('\n'); }
    i += end.index + end[0].length;
    const parts = [];
    for (;;) {
      const a = text.search(/(?<!\$)\$\{/);
      if (a < 0) break;
      const b = text.indexOf('}', a);
      parts.push({ k: 'lit', v: text.slice(0, a) }, parseHcl(`x = ${text.slice(a + 2, b)}\n`, file).attrs.x);
      text = text.slice(b + 1);
    }
    return tmpl([...parts, { k: 'lit', v: text.replaceAll('$${', '${') }]);
  };
  const items = (close, read) => {
    const from = line();
    const v = [];
    for (;;) {
      ws();
      if (src[i] === close) { i++; return v; }
      v.push(read());
      ws();
      if (src[i] === ',') i++;
      else if (src[i] !== close) { const ln = Math.min(line(), rows.length); stop('Missing item separator', 'Expected a comma to mark the beginning of the next item.', pos(ln, { from })); }
    }
  };
  // [for x in list : value if condition] and {for k, v in map : key => value}
  const loop = (close) => {
    ws(); ident(); ws();
    const names = [ident()];
    ws(); if (src[i] === ',') { i++; ws(); names.push(ident()); ws(); }
    const word = ident();
    if (word !== 'in') stop('Invalid \'for\' expression', 'For expression requires the \'in\' keyword after its name declarations.');
    const from = expr(); ws();
    if (src[i] !== ':') stop('Invalid \'for\' expression', 'For expression requires a colon after the collection expression.');
    i++;
    let key = null;
    let val = expr(); ws();
    if (close === '}') { if (!src.startsWith('=>', i)) stop('Invalid \'for\' expression', 'Key expression is required when building an object, followed by "=>".'); i += 2; key = val; val = expr(); ws(); }
    let cond = null;
    if (/^if\b/.test(src.slice(i, i + 3))) { i += 2; cond = expr(); ws(); }
    if (src[i] !== close) stop('Invalid \'for\' expression', 'Extra characters after the end of the \'for\' expression.');
    i++;
    return { k: 'for', names, from, key, val, cond };
  };
  const primary = () => {
    ws(false);
    const c = src[i];
    const ln = line();
    if (c === '"') return str();
    if (src.startsWith('<<', i)) return heredoc();
    if (c === '(') { i++; ws(); const e = expr(); ws(); if (src[i] !== ')') stop('Unbalanced parentheses', 'Expected a closing parenthesis to terminate the expression.'); i++; return trail(e); }
    if (c === '!') { i++; return { k: 'not', e: primary() }; }
    if (c === '-') { i++; return { k: 'op', op: '-', l: { k: 'lit', v: 0 }, r: primary() }; }
    if (c === '[') { i++; if (/^\s*for\s/.test(src.slice(i, i + 40))) return trail(loop(']')); return trail({ k: 'list', v: items(']', () => expr()) }); }
    if (c === '{') {
      i++;
      if (/^\s*for\s/.test(src.slice(i, i + 40))) return trail(loop('}'));
      const v = [];
      for (;;) {
        ws();
        if (src[i] === '}') { i++; return trail({ k: 'map', v }); }
        if (i >= src.length) stop('Unterminated object constructor expression', 'There is no corresponding closing brace before the end of the file. This may be caused by incorrect brace nesting elsewhere in this file.', pos(ln));
        const key = src[i] === '"' ? str() : src[i] === '(' ? primary() : { k: 'lit', v: ident() ?? stop('Invalid expression', 'Expected the start of an expression, but found an invalid expression token.') };
        ws(false);
        if (src[i] !== '=' && src[i] !== ':') stop('Missing attribute value', 'Expected an attribute value, introduced by an equals sign ("=").');
        i++; ws();
        v.push([key, expr()]);
        ws(false);
        if (src[i] === ',') i++;
        else if (src[i] !== '\n' && src[i] !== '}') stop('Missing attribute separator', 'Expected a newline or comma to mark the beginning of the next attribute.');
      }
    }
    const n = /^\d+(\.\d+)?/.exec(src.slice(i, i + 40));
    if (n) { i += n[0].length; return { k: 'lit', v: Number(n[0]) }; }
    const id = ident();
    if (!id) {
      const bad = diag('Invalid expression', 'Expected the start of an expression, but found an invalid expression token.', pos(ln, c === '\n' ? { to: ln + 1 } : {}));
      throw new TfError(c === "'" ? [diag('Invalid character', 'Single quotes are not valid. Use double quotes (") to enclose strings.', pos()), bad] : [bad]);
    }
    if (id === 'true' || id === 'false') return { k: 'lit', v: id === 'true' };
    if (id === 'null') return { k: 'lit', v: null };
    if (src[i] === '(') { i++; return trail({ k: 'call', fn: id, a: items(')', () => expr()), pos: pos(ln) }); }
    return trail({ k: 'ref', path: [id], pos: pos(ln) });
  };
  const trail = (e) => {
    const path = [];
    for (;;) {
      if (src[i] === '.' && src[i + 1] !== '.') { i++; const p = ident() ?? /^(\d+|\*)/.exec(src.slice(i, i + 9))?.[0] ?? stop('Invalid attribute name', 'An attribute name is required after a dot.'); if (/^[\d*]/.test(p)) i += p.length; path.push(p); }
      else if (src[i] === '[') { i++; ws(); if (src[i] === '*') { i++; path.push('*'); } else path.push(expr()); ws(); if (src[i] !== ']') stop('Missing close bracket on index', 'The index operator must end with a closing bracket ("]").'); i++; }
      else if (e.k === 'ref') { e.path.push(...path); return e; } else return path.length ? { k: 'dig', e, path } : e;
    }
  };
  const level = (n) => {
    if (n === OPS.length) return primary();
    let l = level(n + 1);
    for (;;) {
      ws(false);
      const op = OPS[n].find((o) => src.startsWith(o, i));
      if (!op) return l;
      i += op.length; ws();
      l = { k: 'op', op, l, r: level(n + 1) };
    }
  };
  const expr = () => { ws(false); const c = level(0); ws(false); if (src[i] !== '?') return c; i++; ws(); const a = expr(); ws(); if (src[i] !== ':') stop('Missing false expression in conditional', 'The conditional operator (...?...:...) requires a false expression, delimited by a colon.'); i++; ws(); return { k: 'cond', c, a, b: expr() }; };
  const NEEDS = 'An argument or block definition is required here.';
  const body = (open) => {
    const b = { attrs: {}, blocks: [], at: {} };
    for (;;) {
      ws();
      if (i >= src.length) { if (open) stop('Unclosed configuration block', 'There is no closing brace for this block before the end of the file. This may be caused by incorrect brace nesting elsewhere in this file.', open); return b; }
      if (src[i] === '}') { if (!open) stop('Argument or block definition required', NEEDS); i++; return b; }
      const ln = line();
      const col = i - src.lastIndexOf('\n', i - 1);
      const name = ident() ?? stop('Argument or block definition required', NEEDS);
      ws(false);
      if (src[i] === '=' && src[i + 1] !== '=') {
        i++;
        if (name in b.attrs) stop('Attribute redefined', `The argument "${name}" was already set at ${file}:${b.at[name].span}. Each argument may be set only once.`);
        b.attrs[name] = expr();
        b.at[name] = pos(ln, { span: `${ln},${col}-${col + name.length}` });
        ws(false);
        if (src[i] !== '\n' && src[i] !== '}' && i < src.length) {
          if (open?.ln === ln) stop('Invalid single-argument block definition', 'A single-line block definition must end with a closing brace immediately after its single argument definition.');
          stop('Missing newline after argument', 'An argument definition must end with a newline.');
        }
        continue;
      }
      const labels = [];
      while (src[i] === '"' || /[A-Za-z_]/.test(src[i] ?? '')) { labels.push(src[i] === '"' ? str().v : ident()); ws(false); }
      if (!open) ctx = [name, ...labels.map((x) => `"${x}"`)].join(' ');
      const p = pos(ln);
      if (src[i] !== '{') {
        if (src[i] === '\n' || i >= src.length) { const q = open ? p : { ...p, ctx: '' }; stop('Invalid block definition', 'A block definition must have block content delimited by "{" and "}", starting on the same line as the block header.', { ...q, to: ln + 1 }); }
        stop('Argument or block definition required', labels.length ? NEEDS : `${NEEDS} To set an argument, use the equals sign "=" to introduce the argument value.`);
      }
      i++;
      const x = { type: name, labels, file, line: ln, pos: p, span: `${ln},${col}-${col + name.length}` };
      x.body = body(p);
      if (!open) ctx = '';
      b.blocks.push(x);
    }
  };
  return body(null);
}

// ---- functions --------------------------------------------------------------------------------

const REAL = 'abs abspath alltrue anytrue base64decode base64encode base64gzip base64sha256 base64sha512 basename bcrypt can ceil chomp chunklist cidrhost cidrnetmask cidrsubnet cidrsubnets coalesce coalescelist compact concat contains csvdecode dirname distinct element endswith file filebase64 filebase64sha256 filebase64sha512 fileexists filemd5 fileset filesha1 filesha256 filesha512 flatten floor format formatdate formatlist indent index join jsondecode jsonencode keys length log lookup lower matchkeys max md5 merge min nonsensitive one parseint pathexpand plantimestamp pow range regex regexall replace reverse rsadecrypt sensitive setintersection setproduct setsubtract setunion sha1 sha256 sha512 signum slice sort split startswith strcontains strrev substr sum templatefile templatestring textdecodebase64 textencodebase64 timeadd timecmp timestamp title tobool tolist tomap tonumber toset tostring transpose trim trimprefix trimspace trimsuffix try upper urlencode uuid uuidv5 values yamldecode yamlencode zipmap'.split(' ');
const num = (s) => s.split('.').reduce((n, x) => n * 256 + Number(x), 0);
const quad = (n) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join('.');
const sorted = (o) => Object.keys(o).sort();
const pattern = (p, flags) => new RegExp(String(p).replaceAll('(?P<', '(?<'), flags);
const groups = (m) => (m.groups ? { ...m.groups } : m.length > 1 ? m.slice(1).map((x) => x ?? null) : m[0]);
const FNS = {
  toset: (a) => [...new Set(a.map(String))].sort(), tolist: (a) => [...a], tomap: (a) => a, tostring: String, tonumber: Number, tobool: (a) => a === true || a === 'true',
  length: (a) => (typeof a === 'string' || Array.isArray(a) ? a.length : Object.keys(a).length),
  upper: (a) => String(a).toUpperCase(), lower: (a) => String(a).toLowerCase(), title: (a) => String(a).replace(/\b[a-z]/g, (c) => c.toUpperCase()), trimspace: (a) => String(a).trim(), replace: (a, b, c) => String(a).replaceAll(b, c), split: (a, b) => String(b).split(a), join: (a, ...b) => b.flat().join(a),
  merge: (...a) => Object.assign({}, ...a), concat: (...a) => a.flat(), flatten: (a) => a.flat(Infinity), keys: sorted, values: (a) => sorted(a).map((k) => a[k]), contains: (a, b) => a.includes(b), lookup: (a, b, c) => a[b] ?? c, element: (a, b) => a[b % a.length], coalesce: (...a) => a.find((x) => x != null && x !== ''), distinct: (a) => [...new Set(a)], sort: (a) => [...a].sort(), reverse: (a) => [...a].reverse(),
  max: Math.max, min: Math.min, ceil: Math.ceil, floor: Math.floor, abs: Math.abs, sum: (a) => a.reduce((x, y) => x + y, 0), range: (a, b) => (b == null ? Array.from({ length: a }, (_, i) => i) : Array.from({ length: b - a }, (_, i) => a + i)),
  jsonencode: (a) => JSON.stringify(a), format: (f, ...a) => { let i = 0; return f.replace(/%(0?\d*)?[sdv%]/g, (m, w) => (m.endsWith('%') ? '%' : String(a[i++]).padStart(Number(w ?? 0), w?.[0] === '0' ? '0' : ' '))); },
  startswith: (a, b) => String(a).startsWith(b), endswith: (a, b) => String(a).endsWith(b), trimprefix: (a, b) => (a.startsWith(b) ? a.slice(b.length) : a), trimsuffix: (a, b) => (b && a.endsWith(b) ? a.slice(0, -b.length) : a), substr: (a, i, n) => (n < 0 ? a.slice(i) : a.slice(i, i + n)),
  compact: (a) => a.filter((x) => x != null && x !== ''), setunion: (...a) => [...new Set(a.flat())].sort(), zipmap: (a, b) => Object.fromEntries(a.map((k, i) => [k, b[i]])), slice: (a, i, j) => a.slice(i, j), index: (a, b) => { const i = a.indexOf(b); if (i < 0) throw new Error('item not found'); return i; }, one: (a) => { if (a.length > 1) throw new Error('must be a list, set, or tuple value with either zero or one elements'); return a[0] ?? null; }, anytrue: (a) => a.includes(true), alltrue: (a) => a.every((x) => x === true), jsondecode: (a) => JSON.parse(a),
  regex: (p, s) => { const m = pattern(p).exec(s); if (!m) throw new Error('pattern did not match any part of the given string'); return groups(m); }, regexall: (p, s) => [...String(s).matchAll(pattern(p, 'g'))].map(groups),
  cidrhost: (c, n) => { const [net, size] = c.split('/'); return quad(num(net) + (n < 0 ? 2 ** (32 - size) + n : n)); },
  cidrsubnet: (c, bits, n) => { const [net, size] = c.split('/'); const to = Number(size) + bits; return `${quad(num(net) + n * 2 ** (32 - to))}/${to}`; },
};

// ---- evaluation -------------------------------------------------------------------------------

const sim = (m) => { const e = new CmdError(`simulator: ${m}`); e.raw = true; throw e; };
export const checkCall = (e) => { if (!REAL.includes(e.fn)) return diag('Call to unknown function', `There is no function named "${e.fn}".${maybe(e.fn, REAL)}`, e.pos); return null; };

// s.ref(path, pos) finds the value of a reference. s.names holds the names of a for expression.
export function evaluate(e, s) {
  const step = (v, k) => { if (v === UNKNOWN) return v; if (k === '*') return v; const key = typeof k === 'string' ? k : evaluate(k, s); if (key === UNKNOWN) return key; return Array.isArray(v) && typeof k === 'string' && !/^\d+$/.test(k) ? v.map((x) => (x === UNKNOWN ? x : x?.[k])) : v?.[key]; };
  switch (e.k) {
    case 'lit': return e.v;
    case 'list': return e.v.map((x) => evaluate(x, s));
    case 'map': return Object.fromEntries(e.v.map(([k, v]) => [evaluate(k, s), evaluate(v, s)]));
    case 'tmpl': { const p = e.parts.map((x) => evaluate(x, s)); return p.some(hasUnknown) ? UNKNOWN : p.join(''); }
    case 'not': { const v = evaluate(e.e, s); return v === UNKNOWN ? v : !v; }
    case 'cond': { const c = evaluate(e.c, s); return c === UNKNOWN ? c : evaluate(c ? e.a : e.b, s); }
    case 'dig': return e.path.reduce(step, evaluate(e.e, s));
    case 'for': {
      const from = evaluate(e.from, s);
      if (from === UNKNOWN) return UNKNOWN;
      const rows = (Array.isArray(from) ? from.map((v, i) => [i, v]) : sorted(from).map((k) => [k, from[k]])).map(([k, v]) => ({ ...s, names: { ...s.names, ...(e.names[1] ? { [e.names[0]]: k, [e.names[1]]: v } : { [e.names[0]]: v }) } })).filter((x) => !e.cond || evaluate(e.cond, x));
      return e.key ? Object.fromEntries(rows.map((x) => [evaluate(e.key, x), evaluate(e.val, x)])) : rows.map((x) => evaluate(e.val, x));
    }
    case 'op': {
      const l = evaluate(e.l, s);
      const r = evaluate(e.r, s);
      if (hasUnknown(l) || hasUnknown(r)) return UNKNOWN;
      const same = () => JSON.stringify(l) === JSON.stringify(r);
      return { '==': same, '!=': () => !same(), '&&': () => l && r, '||': () => l || r, '>': () => l > r, '<': () => l < r, '>=': () => l >= r, '<=': () => l <= r, '+': () => Number(l) + Number(r), '-': () => l - r, '*': () => l * r, '/': () => l / r, '%': () => l % r }[e.op]();
    }
    case 'call': {
      const bad = checkCall(e);
      if (bad) throw new TfError([bad]);
      if (e.fn === 'can' || e.fn === 'try') {
        for (const x of e.a) {
          try {
            const v = evaluate(x, s);
            if (hasUnknown(v)) return UNKNOWN;
            if (v !== undefined) return e.fn === 'can' ? true : v;
          } catch (err) { if (!(err instanceof TfError)) throw err; }
        }
        return e.fn === 'can' ? false : die('Error in function call', 'Call to function "try" failed: no expression succeeded.\n\nAt least one expression must produce a successful result.', e.pos);
      }
      const a = e.a.map((x) => evaluate(x, s));
      if (e.fn === 'file') return s.read(a[0], e.pos);
      if (!Object.hasOwn(FNS, e.fn)) sim(`${e.fn}() is a real Terraform function, but this site does not simulate it. Simulated here: file, can, try, ${Object.keys(FNS).join(', ')}.`);
      if (a.some(hasUnknown) && !['merge', 'concat', 'length', 'tolist'].includes(e.fn)) return UNKNOWN;
      try { return FNS[e.fn](...a); } catch (x) { return e.fn === 'regex' || e.fn === 'index' || e.fn === 'one' ? die('Error in function call', `Call to function "${e.fn}" failed: ${x.message}.`, e.pos) : die('Invalid function argument', `Invalid value for a parameter of "${e.fn}".`, e.pos); }
    }
    case 'ref': { const [root, ...rest] = e.path; return s.names && Object.hasOwn(s.names, root) ? rest.reduce(step, s.names[root]) : s.ref(e, step); }
    default: return null;
  }
}

// Visits every reference and call in an expression. own: names that a for expression declares.
export function visit(e, fn, own = []) {
  if (Array.isArray(e)) e.forEach((x) => visit(x, fn, own));
  else if (e && typeof e === 'object') {
    if (e.k === 'lit') return;
    if (e.k === 'for') { visit(e.from, fn, own); visit([e.key, e.val, e.cond], fn, [...own, ...e.names]); return; }
    if ((e.k === 'ref' && !own.includes(e.path[0])) || e.k === 'call') fn(e);
    for (const x of [e.v, e.parts, e.a, e.b, e.c, e.e, e.l, e.r, e.path]) if (x && typeof x === 'object') visit(x, fn, own);
  }
}

// ---- fmt --------------------------------------------------------------------------------------

export function fmtHcl(src) {
  let d = 0;
  let doc = null;
  const rows = src.replace(/\r/g, '').split('\n').map((raw) => {
    if (doc) { if (raw.trim() === doc) doc = null; return { t: raw, pad: 0, m: null, raw: true }; }
    const l = raw.trim();
    const bare = l.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/#.*$/, '');
    const open = (bare.match(/[{[(]/g) ?? []).length;
    const close = (bare.match(/[}\])]/g) ?? []).length;
    const lead = (/^[}\])]+/.exec(bare)?.[0] ?? '').length;
    const pad = Math.max(0, d - lead);
    d = Math.max(0, d + open - close);
    doc = /<<-?(\w+)\s*$/.exec(bare)?.[1] ?? null;
    return { t: l, pad, m: !doc && (open === close || open > close) ? /^([\w-]+|"[^"]+")\s*=\s*(.*)$/.exec(l) : null, multi: open > close };
  });
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].m) continue;
    let j = i;
    while (j < rows.length && rows[j].m && rows[j].pad === rows[i].pad && !(j > i && rows[j - 1].multi)) j++;
    const w = Math.max(...rows.slice(i, j).map((r) => (r.multi && j - i > 1 ? 0 : r.m[1].length)));
    for (let k = i; k < j; k++) rows[k].t = `${rows[k].m[1].padEnd(rows[k].multi ? 0 : w)} = ${rows[k].m[2]}`;
    i = j - 1;
  }
  return rows.map((r) => (r.t && !r.raw ? '  '.repeat(r.pad) + r.t : r.t)).join('\n');
}
