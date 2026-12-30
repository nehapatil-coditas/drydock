// sed and awk: small versions of the two languages people use on text files.
import { CmdError } from './vfs.js';

const LIMIT = 300000; // steps, so that an endless loop ends
const fail = (m, code = 1) => { throw new CmdError(m, code); };
const plain = (what) => fail(`simulator: ${what} is real, but this site does not simulate it.`);
const CLASSES = { alpha: 'A-Za-z', digit: '0-9', alnum: 'A-Za-z0-9', upper: 'A-Z', lower: 'a-z', space: '\\s', blank: ' \\t', punct: '!-\\/:-@\\[-`{-~', xdigit: '0-9A-Fa-f' };
export const posix = (src) => src.replace(/\[:(\w+):\]/g, (all, k) => CLASSES[k] ?? all);

// ---- sed --------------------------------------------------------------------------------------

function parseSed(src, regex, ext) {
  let i = 0;
  const bad = (m, at = i) => fail(`-e expression #1, char ${at}: ${m}`);
  const blank = (re) => { while (i < src.length && re.test(src[i])) i++; };
  // Reads up to the separator. A separator with a backslash in front belongs to the text.
  const upTo = (sep, what) => {
    let t = '';
    let set = false;
    for (; i < src.length; i++) {
      const c = src[i];
      if (c === '\\' && i + 1 < src.length) { t += src[i + 1] === sep ? sep : c + src[i + 1]; i++; continue; }
      if (c === '[' && what !== 'text') set = true;
      if (c === ']') set = false;
      if (c === sep && !(set && what === 'address')) { i++; return t; }
      t += c;
    }
    return bad(what === 'address' ? 'unterminated address regex' : `unterminated \`${what === 'y' ? 'y' : 's'}' command`, src.length);
  };
  const re = (t, flags = '') => { if (!t) return { last: true, flags }; const r = regex(posix(t), { E: ext, i: /i/i.test(flags) }); return { re: r }; };
  const address = () => {
    let m = /^(\d+)~(\d+)/.exec(src.slice(i));
    if (m) { i += m[0].length; return { first: +m[1], step: +m[2] }; }
    m = /^\d+/.exec(src.slice(i));
    if (m) { i += m[0].length; return { n: +m[0] }; }
    if (src[i] === '$') { i++; return { end: true }; }
    if (src[i] === '/' || src[i] === '\\') {
      const sep = src[i] === '/' ? '/' : src[++i];
      i++;
      const t = upTo(sep, 'address');
      const flag = src[i] === 'I' ? (i++, 'i') : '';
      return re(t, flag);
    }
    return null;
  };
  const block = (inner) => {
    const out = [];
    for (;;) {
      blank(/[\s;]/);
      if (i >= src.length) { if (inner) bad("unmatched `{'", 0); return out; }
      if (src[i] === '#') { while (i < src.length && src[i] !== '\n') i++; continue; }
      if (src[i] === '}') { i++; if (!inner) bad("unexpected `}'"); return out; }
      const c = { a: address() };
      if (c.a) {
        blank(/\s/);
        if (src[i] === ',') { i++; blank(/\s/); const plus = /^\+(\d+)/.exec(src.slice(i)); if (plus) { i += plus[0].length; c.b = { plus: +plus[1] }; } else c.b = address() ?? bad("unexpected `,'"); }
        blank(/\s/);
      }
      while (src[i] === '!') { c.not = true; i++; blank(/\s/); }
      if (i >= src.length) bad('missing command');
      const k = c.k = src[i++];
      if (k === '{') c.list = block(true);
      else if (k === 's') {
        const sep = src[i++] ?? bad("unterminated `s' command", src.length);
        const from = upTo(sep, 's');
        c.to = upTo(sep, 'text');
        const fl = /^[gpiI\d]*/.exec(src.slice(i))[0];
        i += fl.length;
        if (i < src.length && !/[\s;}#]/.test(src[i])) { if (/[mMew]/.test(src[i])) plain(`the ${src[i]} flag of sed`); i++; bad("unknown option to `s'"); }
        Object.assign(c, { from: re(from, fl), g: fl.includes('g'), p: fl.includes('p'), nth: Number(/\d+/.exec(fl)?.[0] ?? 1) });
      } else if (k === 'y') { const sep = src[i++]; c.from = upTo(sep, 'y'); c.to = upTo(sep, 'y'); if (c.from.length !== c.to.length) bad("strings for `y' command are different lengths"); }
      else if ('aic'.includes(k)) {
        blank(/[ \t]/);
        if (i >= src.length) bad("expected \\ after `a', `c' or `i'");
        if (src[i] === '\\') { i++; if (/^[ \t]*\n/.test(src.slice(i))) { blank(/[ \t]/); i++; } }
        let t = '';
        for (; i < src.length && src[i] !== '\n'; i++) { if (src[i] === '\\' && i + 1 < src.length) i++; t += src[i]; }
        c.text = t;
      } else if ('dpqQ=nNhHgGxPD'.includes(k)) {
        blank(/[ \t]/);
        if ('qQ'.includes(k)) { const m = /^\d+/.exec(src.slice(i)); if (m) { c.code = +m[0]; i += m[0].length; } }
        blank(/[ \t]/);
        if (i < src.length && !/[\s;}#]/.test(src[i])) { i++; bad('extra characters after command'); }
      } else if (/[bBtTlrRwWevFz:]/.test(k)) plain(`the ${k} command of sed`);
      else bad(`unknown command: \`${k}'`);
      out.push(c);
    }
  };
  return block(false);
}

const replacement = (t, m) => {
  let mode = '';
  let once = '';
  let out = '';
  const add = (s) => {
    let x = mode === 'U' ? s.toUpperCase() : mode === 'L' ? s.toLowerCase() : s;
    if (once && x) { x = (once === 'u' ? x[0].toUpperCase() : x[0].toLowerCase()) + x.slice(1); once = ''; }
    out += x;
  };
  for (let i = 0; i < t.length; i++) {
    if (t[i] === '&') add(m[0]);
    else if (t[i] !== '\\') add(t[i]);
    else {
      const c = t[++i] ?? '\\';
      if (/\d/.test(c)) add(m[+c] ?? '');
      else if ('ULE'.includes(c)) mode = c === 'E' ? '' : c;
      else if ('ul'.includes(c)) once = c;
      else add({ n: '\n', t: '\t', r: '\r' }[c] ?? c);
    }
  }
  return out;
};

// Returns a function from a text to { out, code }. The parsing happens once, so a mistake shows before any file is read.
export function sedProgram(scripts, { quiet, ext, regex }) {
  const prog = parseSed(scripts.join('\n'), regex, ext);
  return (text) => {
    const rows = text.split('\n');
    const closed = rows.at(-1) === '';
    if (closed) rows.pop();
    const on = new Map();
    let out = '';
    let n = 0;
    let hold = '';
    let last = null;
    let steps = 0;
    const re = (x) => { if (x.last) return last ?? fail('-e expression #1, char 0: no previous regular expression'); last = x.re; return x.re; };
    const print = (s) => { out += `${s}\n`; };
    while (n < rows.length) {
      let s = rows[n++];
      let after = '';
      let end = null; // d: next line without printing, q: stop
      const hit = (a) => (a.n != null ? a.n === n : a.end ? n === rows.length : a.step != null ? (a.step ? n >= a.first && (n - a.first) % a.step === 0 : n === a.first) : re(a).test(s));
      const chosen = (c) => {
        if (!c.a) return true;
        if (!c.b) return hit(c.a);
        const from = on.get(c);
        if (from) {
          if (c.b.n != null && n > c.b.n) { on.delete(c); return hit(c.a) ? (c.b.n > n && on.set(c, n), true) : false; }
          if (c.b.plus != null ? n >= from + c.b.plus : hit(c.b)) on.delete(c);
          return true;
        }
        if (!hit(c.a)) return false;
        if (!(c.b.n != null && c.b.n <= n) && c.b.plus !== 0) on.set(c, n);
        return true;
      };
      const run = (list) => {
        for (const c of list) {
          if (++steps > LIMIT) fail('simulator: this sed script runs for too long, so it was stopped.');
          if (chosen(c) === !!c.not) continue;
          if (c.k === '{') run(c.list);
          else if (c.k === 's') {
            const r = re(c.from);
            let k = 0;
            let did = false;
            s = s.replace(new RegExp(r.source, `g${r.flags.includes('i') ? 'i' : ''}`), (...m) => { k++; if (c.g ? k < c.nth : k !== c.nth) return m[0]; did = true; return replacement(c.to, m); });
            if (did && c.p) print(s);
          } else if (c.k === 'y') s = [...s].map((x) => { const at = c.from.indexOf(x); return at < 0 ? x : c.to[at]; }).join('');
          else if (c.k === 'p') print(s);
          else if (c.k === 'P') print(s.split('\n')[0]);
          else if (c.k === '=') print(n);
          else if (c.k === 'a') after += `${c.text}\n`;
          else if (c.k === 'i') print(c.text);
          else if (c.k === 'c') { if (!c.b || c.not || !on.has(c)) print(c.text); end = 'd'; }
          else if (c.k === 'd') end = 'd';
          else if (c.k === 'D') { if (s.includes('\n')) plain('the D command of sed on several lines'); end = 'd'; }
          else if (c.k === 'q' || c.k === 'Q') end = c;
          else if (c.k === 'n') { if (n >= rows.length) { end = { k: 'q' }; } else { if (!quiet) print(s); out += after; after = ''; s = rows[n++]; } }
          else if (c.k === 'N') { if (n >= rows.length) end = { k: 'q' }; else s += `\n${rows[n++]}`; }
          else if (c.k === 'h') hold = s;
          else if (c.k === 'H') hold += `\n${s}`;
          else if (c.k === 'g') s = hold;
          else if (c.k === 'G') s += `\n${hold}`;
          else if (c.k === 'x') [s, hold] = [hold, s];
          if (end) return;
        }
      };
      run(prog);
      const open = !closed && n === rows.length && !after;
      if (end !== 'd' && end?.k !== 'Q' && !quiet) { print(s); if (after) out += after; }
      else out += after;
      if (open && out.endsWith(`${s}\n`)) out = out.slice(0, -1);
      if (end?.k) return { out, code: end.code ?? 0 };
    }
    return { out, code: 0 };
  };
}

// ---- awk --------------------------------------------------------------------------------------

const WORDS = new Set(['BEGIN', 'END', 'print', 'printf', 'if', 'else', 'while', 'do', 'for', 'in', 'next', 'exit', 'break', 'continue', 'delete', 'getline', 'function', 'func', 'return', 'nextfile']);
const CALLS = new Set(['length', 'substr', 'index', 'split', 'sub', 'gsub', 'match', 'tolower', 'toupper', 'sprintf', 'int', 'sqrt', 'log', 'exp', 'sin', 'cos', 'atan2', 'rand', 'srand', 'system', 'close', 'fflush']);
const SIGNS = ['**=', '&&', '||', '==', '!=', '<=', '>=', '>>', '++', '--', '+=', '-=', '*=', '/=', '%=', '^=', '!~', '**', '{', '}', '(', ')', '[', ']', ';', ',', '+', '-', '*', '/', '%', '^', '!', '<', '>', '|', '?', ':', '~', '$', '='];
const escapes = (s) => s.replace(/\\(.)/gs, (all, c) => ({ n: '\n', t: '\t', r: '\r', '\\': '\\', '"': '"', '/': '/', a: '\x07' }[c] ?? all));

function awkTokens(src) {
  const out = [];
  let line = 1;
  let i = 0;
  const wrong = (m) => fail(`line ${line}: ${m}`, 2);
  while (i < src.length) {
    const rest = src.slice(i);
    let m;
    if ((m = /^(?:[ \t\r]+|\\\r?\n|#[^\n]*)/.exec(rest))) { i += m[0].length; continue; }
    if (rest[0] === '\n') { out.push({ t: 'nl', line: line++ }); i++; continue; }
    const add = (t, v, len) => { out.push({ t, v, line, near: rest.slice(0, len), tight: rest[len] === '(' }); i += len; };
    if (rest[0] === '"') {
      m = /^"((?:\\[\s\S]|[^"\\\n])*)"/.exec(rest) ?? wrong(`runaway string constant ${rest.split('\n')[0]} ...`);
      add('str', escapes(m[1]), m[0].length); continue;
    }
    if ((m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(rest))) { add('num', Number(m[0]), m[0].length); continue; }
    if ((m = /^[A-Za-z_]\w*/.exec(rest))) { add(WORDS.has(m[0]) ? m[0] : CALLS.has(m[0]) ? 'call' : 'name', m[0], m[0].length); continue; }
    const p = out.at(-1)?.t;
    if (rest[0] === '/' && !['num', 'str', 'name', ')', ']', '$', 'call', '++', '--'].includes(p)) {
      m = /^\/((?:\\.|\[\^?\]?(?:[^\]\n])*\]|[^/\\\n])+)\//.exec(rest) ?? wrong(`runaway regular expression ${rest.split('\n')[0]} ...`);
      add('re', m[1].replace(/\\\//g, '/'), m[0].length); continue;
    }
    const s = SIGNS.find((x) => rest.startsWith(x)) ?? wrong(`syntax error at or near ${rest[0]}`);
    add(s, s, s.length);
  }
  out.push({ t: 'end', line: line + 1 });
  return out;
}

function parseAwk(src) {
  const toks = awkTokens(src);
  let i = 0;
  let depth = 0;
  let noIn = 0;
  let noGt = 0;
  const is = (...t) => t.includes(toks[i].t);
  const wrong = () => { const k = toks[i]; return fail(`line ${k.line}: ${k.t === 'end' ? (depth ? 'missing } near end of file' : 'syntax error at or near end of file') : `syntax error at or near ${k.t === 'nl' ? 'end of line' : k.near}`}`, 2); };
  const eat = (t) => (is(t) ? toks[i++] : wrong());
  const opt = (t) => (is(t) ? toks[i++] : null);
  const nls = () => { while (is('nl')) i++; };
  const ends = () => { while (is('nl', ';')) i++; };
  const free = (fn) => { const a = [noIn, noGt]; noIn = noGt = 0; const r = fn(); [noIn, noGt] = a; return r; };
  const list = (end) => { const a = []; nls(); while (!is(end)) { a.push(expr()); nls(); if (!opt(',')) break; nls(); } return a; };
  const lvalue = (e) => ['var', 'item', 'field'].includes(e.k);

  function expr() {
    const c = binary(0);
    if (is('?')) { i++; nls(); const a = expr(); nls(); eat(':'); nls(); return { k: 'if?', c, a, b: expr() }; }
    if (is('=', '+=', '-=', '*=', '/=', '%=', '^=', '**=') && lvalue(c)) { const op = toks[i++].t.replace('**', '^'); nls(); return { k: 'set', to: c, op: op.slice(0, -1), v: expr() }; }
    return c;
  }
  const LEVELS = [['||'], ['&&'], ['in'], ['~', '!~'], ['<', '<=', '==', '!=', '>', '>=']];
  function binary(n) {
    if (n === LEVELS.length) return concat();
    let l = binary(n + 1);
    while (is(...LEVELS[n]) && !(is('in') && noIn) && !(is('>') && noGt)) {
      const op = toks[i++].t;
      if (n < 2) nls();
      if (op === 'in') { l = { k: 'in', i: l, a: eat('name').v }; continue; }
      l = { k: 'op', op, l, r: binary(n + 1) };
      if (n === 4) break;
    }
    return l;
  }
  const starts = () => is('num', 'str', 're', 'name', 'call', '$', '!', '(', '-', '+', '++', '--');
  function concat() {
    let l = additive();
    while (starts() && !is('+', '-', 're') && !(is('in'))) l = { k: 'cat', l, r: additive() };
    return l;
  }
  function chain(ops, next) { let l = next(); while (is(...ops)) { const op = toks[i++].t; l = { k: 'op', op, l, r: next() }; } return l; }
  const additive = () => chain(['+', '-'], () => chain(['*', '/', '%'], unary));
  function unary() {
    if (is('!', '-', '+')) { const op = toks[i++].t; return { k: 'un', op, e: unary() }; }
    return power();
  }
  function power() { const l = postfix(); if (!is('^', '**')) return l; i++; return { k: 'op', op: '^', l, r: is('-', '+', '!') ? unary() : power() }; }
  function postfix() {
    if (is('++', '--')) { const op = toks[i++].t; const e = primary(); return lvalue(e) ? { k: 'inc', op, e, pre: true } : wrong(); }
    const e = primary();
    if (is('++', '--') && lvalue(e)) return { k: 'inc', op: toks[i++].t, e };
    return e;
  }
  function primary() {
    const t = toks[i];
    if (is('num', 'str')) { i++; return { k: 'val', v: t.v }; }
    if (is('re')) { i++; return { k: 're', re: t.v }; }
    if (is('$')) { i++; return { k: 'field', e: is('++', '--') ? postfix() : is('-') ? unary() : primary() }; }
    if (is('(')) {
      i++;
      const a = free(() => list(')'));
      eat(')');
      if (a.length > 1 && is('in')) { i++; return { k: 'in', i: { k: 'key', a }, a: eat('name').v }; }
      return a.length === 1 ? { k: 'group', e: a[0] } : a.length ? { k: 'many', a } : wrong();
    }
    if (is('call')) {
      i++;
      if (!is('(')) return t.v === 'length' ? { k: 'call', fn: 'length', a: [] } : wrong();
      i++;
      const a = free(() => list(')'));
      eat(')');
      if (['system', 'close', 'fflush', 'rand', 'srand'].includes(t.v)) plain(`${t.v}() of awk`);
      return { k: 'call', fn: t.v, a };
    }
    if (is('name')) {
      i++;
      if (is('(') && t.tight) fail(`line ${t.line}: function ${t.v} never defined`, 2);
      if (!opt('[')) return { k: 'var', n: t.v };
      const a = free(() => list(']'));
      eat(']');
      return { k: 'item', n: t.v, i: a.length > 1 ? { k: 'key', a } : a[0] ?? wrong() };
    }
    if (is('getline', 'function', 'func')) plain(`${t.v} of awk`);
    return wrong();
  }
  function simple() {
    const t = toks[i];
    if (is('print', 'printf')) {
      i++;
      noGt++;
      let a = [];
      if (!is(';', 'nl', '}', '>', '>>', '|', 'end')) { a = [expr()]; while (opt(',')) { nls(); a.push(expr()); } }
      if (a.length === 1 && a[0].k === 'many') a = a[0].a;
      if (t.t === 'printf' && !a.length) wrong();
      let to = null;
      if (is('|')) plain('print into another command inside awk');
      if (is('>', '>>')) { const more = toks[i++].t === '>>'; to = { more, e: concat() }; }
      noGt--;
      return { k: t.t, a, to };
    }
    if (is('delete')) { i++; const n = eat('name').v; if (!opt('[')) return { k: 'delete', n }; const a = free(() => list(']')); eat(']'); return { k: 'delete', n, i: a.length > 1 ? { k: 'key', a } : a[0] }; }
    return { k: 'expr', e: expr() };
  }
  function stop() { if (!is('}', 'end')) { if (!is(';', 'nl')) wrong(); i++; } }
  function body() { nls(); if (opt(';')) return { k: 'block', list: [] }; return statement(); }
  function statement() {
    if (is('{')) return block();
    if (opt('if')) {
      eat('('); const c = free(expr); eat(')');
      const a = body();
      const at = i;
      ends();
      if (opt('else')) return { k: 'if', c, a, b: body() };
      i = at;
      return { k: 'if', c, a };
    }
    if (opt('while')) { eat('('); const c = free(expr); eat(')'); return { k: 'while', c, a: body() }; }
    if (opt('do')) { const a = body(); ends(); eat('while'); eat('('); const c = free(expr); eat(')'); stop(); return { k: 'do', c, a }; }
    if (opt('for')) {
      eat('(');
      if (is('name') && toks[i + 1].t === 'in' && toks[i + 3]?.t === ')') { const v = toks[i].v; i += 2; const n = eat('name').v; eat(')'); return { k: 'each', v, n, a: body() }; }
      const s = is(';') ? null : simple(); eat(';'); nls();
      const c = is(';') ? null : expr(); eat(';'); nls();
      const z = is(')') ? null : simple(); eat(')');
      return { k: 'for', s, c, z, a: body() };
    }
    if (is('next', 'break', 'continue')) { const k = toks[i++].t; stop(); return { k }; }
    if (opt('exit')) { const e = is(';', 'nl', '}', 'end') ? null : expr(); stop(); return { k: 'exit', e }; }
    if (is('return', 'nextfile')) plain(`${toks[i].t} of awk`);
    const s = simple();
    stop();
    return s;
  }
  function block() {
    eat('{');
    depth++;
    const a = [];
    ends();
    while (!is('}')) { a.push(statement()); ends(); }
    depth--;
    i++;
    return { k: 'block', list: a };
  }
  const rules = [];
  ends();
  while (!is('end')) {
    const r = {};
    if (is('BEGIN', 'END')) { r.when = toks[i++].t; if (!is('{')) wrong(); } else if (is('function', 'func')) plain('a function of your own in awk');
    else if (!is('{')) { r.from = expr(); if (opt(',')) { nls(); r.to = expr(); } }
    if (is('{')) r.run = block();
    rules.push(r);
    if (!is('end', 'nl', ';') && !r.run) wrong();
    ends();
  }
  return rules;
}

const NUMBER = /^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?\s*$/;
const general = (n, p = 6) => {
  if (!Number.isFinite(n)) return Number.isNaN(n) ? 'nan' : n > 0 ? 'inf' : '-inf';
  if (n === 0) return '0';
  const e = Math.floor(Math.log10(Math.abs(Number(n.toPrecision(p || 1)))));
  if (e < -4 || e >= (p || 1)) return n.toExponential((p || 1) - 1).replace(/\.?0+e/, 'e').replace(/e([+-])(\d)$/, 'e$10$2');
  return Number(n.toPrecision(p || 1)).toFixed(Math.max(0, (p || 1) - 1 - e)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
};
const num = (v) => (typeof v === 'number' ? v : v == null ? 0 : typeof v === 'object' ? v.n : parseFloat(/^\s*[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(v)?.[0] ?? '0'));
const str = (v) => (v == null ? '' : typeof v === 'number' ? (Number.isInteger(v) ? String(v) : general(v)) : typeof v === 'object' ? v.s : v);
const read = (s) => (NUMBER.test(s) ? { s, n: Number(s) } : s); // text from a file that looks like a number counts as one
const truth = (v) => (typeof v === 'object' && v ? v.n !== 0 : typeof v === 'number' ? v !== 0 : !!v);

export function format(f, args) {
  let k = 0;
  const next = () => args[k++];
  return f.replace(/%([-+ 0#]*)(\*|\d+)?(?:\.(\*|\d+)?)?([a-zA-Z%])/g, (all, flags, width, prec, c) => {
    if (c === '%') return '%';
    const dot = /\.(\*|\d*)/.test(all);
    let left = flags.includes('-');
    let w = width === '*' ? num(next()) : Number(width ?? 0);
    if (w < 0) { left = true; w = -w; }
    const p = dot ? (prec === '*' ? num(next()) : Number(prec ?? 0)) : null;
    if (!'dicsfeEgGxXouF'.includes(c)) return all;
    const v = next();
    let s;
    if (c === 's') s = p == null ? str(v) : str(v).slice(0, p);
    else if (c === 'c') s = typeof v === 'number' ? String.fromCharCode(v) : str(v).slice(0, 1);
    else {
      const n = num(v);
      const a = Math.abs(n);
      if ('diu'.includes(c)) s = String(Math.trunc(a)).padStart(p ?? 0, '0');
      else if ('xXo'.includes(c)) { s = Math.trunc(a).toString(c === 'o' ? 8 : 16); if (c === 'X') s = s.toUpperCase(); }
      else if ('fF'.includes(c)) s = a.toFixed(Math.min(p ?? 6, 60));
      else if ('eE'.includes(c)) { s = a.toExponential(Math.min(p ?? 6, 60)).replace(/e([+-])(\d)$/, 'e$10$2'); if (c === 'E') s = s.toUpperCase(); }
      else s = general(a, p ?? 6);
      const sign = n < 0 && /[1-9]|inf|nan/.test(s) ? '-' : flags.includes('+') ? '+' : flags.includes(' ') ? ' ' : '';
      if (flags.includes('0') && !left && !(p != null && 'diu'.includes(c))) s = s.padStart(Math.min(w, 2000) - sign.length, '0');
      s = sign + s;
    }
    w = Math.min(w, 2000);
    return left ? s.padEnd(w) : s.padStart(w);
  });
}

// files: [{ name, text }] or { set: [name, value] }, both read only when awk gets there.
export function runAwk(src, { fs, vars, files, write }) {
  const rules = parseAwk(src);
  const V = Object.assign(Object.create(null), { FS: ' ', OFS: ' ', ORS: '\n', RS: '\n', NR: 0, NF: 0, FNR: 0, SUBSEP: '\x1c', FILENAME: '' });
  const A = Object.create(null);
  const res = new Map();
  const on = new Set();
  let out = '';
  let steps = 0;
  let line = '';
  let F = [];
  const regex = (t) => { if (!res.has(t)) { let r; try { r = new RegExp(posix(t)); } catch { fail(`regular expression compile failed (${/[([]/.exec(t)?.[0] === '[' ? 'bad class -- [], [^] or [' : 'missing operand or bracket'})\n${t}`, 2); } res.set(t, r); } return res.get(t); };
  const cut = (s, by) => {
    if (s === '') return [];
    if (by === ' ') return s.trim() === '' ? [] : s.trim().split(/\s+/);
    if (by === '') return [...s];
    return s.split(by.length === 1 && by !== '\\' ? by : new RegExp(regex(by).source.replace(/\((?!\?)/g, '(?:')));
  };
  const load = (s) => { line = s; F = cut(s, str(V.FS)); V.NF = F.length; };
  const join = () => { line = F.map((x) => x ?? '').join(str(V.OFS)); };
  const arr = (n) => { if (n in V) fail(`line 1: type error in arg: ${n} is not an array`, 2); return A[n] ??= new Map(); };
  const put = (e, v) => {
    if (e.k === 'item') arr(e.n).set(str(ev(e.i)), v);
    else if (e.k === 'field') {
      const n = Math.trunc(num(ev(e.e)));
      if (n < 0 || n > 10000) fail(`negative field index $${n}`, 2);
      if (!n) load(str(v)); else { while (F.length < n) F.push(''); F[n - 1] = str(v); V.NF = F.length; join(); }
    } else {
      if (e.n in A) fail(`line 1: type error in arg: cannot use array ${e.n} as a plain value`, 2);
      V[e.n] = v;
      if (e.n === 'NF') { const n = Math.max(0, Math.min(10000, Math.trunc(num(v)))); while (F.length < n) F.push(''); F.length = n; join(); }
    }
    return v;
  };
  const math = (op, a, b) => {
    if ((op === '/' || op === '%') && b === 0) fail(op === '/' ? 'division by zero' : 'division by zero in %', 2);
    return { '+': () => a + b, '-': () => a - b, '*': () => a * b, '/': () => a / b, '%': () => a % b, '^': () => a ** b }[op]();
  };
  const isRe = (e) => (e.k === 're' ? regex(e.re) : regex(str(ev(e))));
  const swap = (fn, a) => {
    const to = a[2] ?? { k: 'field', e: { k: 'val', v: 0 } };
    const by = str(ev(a[1]));
    let n = 0;
    const s = str(ev(to)).replace(new RegExp(isRe(a[0]).source, fn === 'gsub' ? 'g' : ''), (m) => { n++; return by.replace(/\\\\|\\&|&/g, (x) => (x === '&' ? m : x === '\\&' ? '&' : '\\')); });
    if (n && ['var', 'item', 'field'].includes(to.k)) put(to, s);
    return n;
  };
  function call(fn, a) {
    if (fn === 'length') return !a.length ? line.length : a[0].k === 'var' && a[0].n in A ? A[a[0].n].size : str(ev(a[0])).length;
    if (fn === 'sub' || fn === 'gsub') return a.length < 2 ? fail(`line 1: wrong number of arguments in call to ${fn}`, 2) : swap(fn, a);
    if (!a.length || (['index', 'split', 'match', 'substr'].includes(fn) && a.length < 2)) fail(`line 1: not enough arguments in call to ${fn}`, 2);
    if (fn === 'split') { const parts = cut(str(ev(a[0])), a[2] ? (a[2].k === 're' ? a[2].re : str(ev(a[2]))) : str(V.FS)); A[a[1].n] = new Map(parts.map((x, i) => [String(i + 1), read(x)])); return parts.length; }
    if (fn === 'match') { const m = isRe(a[1]).exec(str(ev(a[0]))); V.RSTART = m ? m.index + 1 : 0; V.RLENGTH = m ? m[0].length : -1; return V.RSTART; }
    const v = a.map(ev);
    switch (fn) {
      case 'substr': { const s = str(v[0]); const from = Math.round(num(v[1])); const to = v.length > 2 ? from + Math.round(num(v[2])) : Infinity; return s.slice(Math.max(0, from - 1), Math.max(0, to - 1)); }
      case 'index': return str(v[0]).indexOf(str(v[1])) + 1;
      case 'tolower': return str(v[0]).toLowerCase();
      case 'toupper': return str(v[0]).toUpperCase();
      case 'sprintf': return format(str(v[0]), v.slice(1));
      case 'int': return Math.trunc(num(v[0]));
      case 'atan2': return Math.atan2(num(v[0]), num(v[1]));
      default: return Math[fn](num(v[0]));
    }
  }
  function ev(e) {
    if (++steps > LIMIT) fail('simulator: this awk program runs for too long, so it was stopped.', 2);
    switch (e.k) {
      case 'val': return e.v;
      case 'group': return ev(e.e);
      case 're': return Number(regex(e.re).test(line));
      case 'var': if (e.n in A) fail(`line 1: type error in arg: cannot use array ${e.n} as a plain value`, 2); return V[e.n];
      case 'field': { const n = Math.trunc(num(ev(e.e))); if (n < 0) fail(`negative field index $${n}`, 2); return read(n ? F[n - 1] ?? '' : line) || undefined; }
      case 'item': { const m = arr(e.n); const k = str(ev(e.i)); if (!m.has(k)) m.set(k, undefined); return m.get(k); }
      case 'key': return e.a.map((x) => str(ev(x))).join(str(V.SUBSEP));
      case 'many': return fail('line 1: syntax error at or near ,', 2);
      case 'in': return Number(arr(e.a).has(str(ev(e.i))));
      case 'cat': { const l = str(ev(e.l)); const s = l + str(ev(e.r)); return s.length > 1e6 ? fail('simulator: this text gets too long.', 2) : s; }
      case 'un': { const v = ev(e.e); return e.op === '!' ? Number(!truth(v)) : e.op === '-' ? -num(v) : num(v); }
      case 'inc': { const old = num(ev(e.e)); const now = e.op === '++' ? old + 1 : old - 1; put(e.e, now); return e.pre ? now : old; }
      case 'set': { const v = ev(e.v); return put(e.to, e.op ? math(e.op, num(ev(e.to)), num(v)) : v); }
      case 'if?': return truth(ev(e.c)) ? ev(e.a) : ev(e.b);
      case 'call': return call(e.fn, e.a);
      default: {
        if (e.op === '&&') return Number(truth(ev(e.l)) && truth(ev(e.r)));
        if (e.op === '||') return Number(truth(ev(e.l)) || truth(ev(e.r)));
        if (e.op === '~' || e.op === '!~') { const hit = isRe(e.r).test(str(ev(e.l))); return Number(hit === (e.op === '~')); }
        const l = ev(e.l);
        const r = ev(e.r);
        if (!['<', '<=', '==', '!=', '>', '>='].includes(e.op)) return math(e.op, num(l), num(r));
        const [a, b] = [l, r].every((v) => typeof v !== 'string') ? [num(l), num(r)] : [str(l), str(r)];
        return Number({ '<': a < b, '<=': a <= b, '==': a === b, '!=': a !== b, '>': a > b, '>=': a >= b }[e.op]);
      }
    }
  }
  const JUMP = { next: true, exit: true, break: true, continue: true };
  // Returns the name of a jump, or null when the statement just ended.
  function run(s) {
    if (++steps > LIMIT) fail('simulator: this awk program runs for too long, so it was stopped.', 2);
    if (JUMP[s.k]) { if (s.e) V['?'] = num(ev(s.e)); return s.k; }
    const loop = () => { const j = run(s.a); return j === 'break' ? 'stop' : j === 'continue' ? null : j; };
    switch (s.k) {
      case 'block': for (const x of s.list) { const j = run(x); if (j) return j; } return null;
      case 'expr': ev(s.e); return null;
      case 'print': case 'printf': {
        const v = s.a.map(ev);
        const t = s.k === 'printf' ? format(str(v[0]), v.slice(1)) : (v.length ? v.map(str).join(str(V.OFS)) : line) + str(V.ORS);
        if (s.to) write(str(ev(s.to.e)), t, s.to.more); else out += t;
        return null;
      }
      case 'delete': if (s.i) arr(s.n).delete(str(ev(s.i))); else A[s.n] = new Map(); return null;
      case 'if': return truth(ev(s.c)) ? run(s.a) : s.b ? run(s.b) : null;
      case 'while': while (truth(ev(s.c))) { const j = loop(); if (j) return j === 'stop' ? null : j; } return null;
      case 'do': do { const j = loop(); if (j) return j === 'stop' ? null : j; } while (truth(ev(s.c))); return null;
      case 'for': if (s.s) run(s.s); while (!s.c || truth(ev(s.c))) { const j = loop(); if (j) return j === 'stop' ? null : j; if (s.z) run(s.z); if (++steps > LIMIT) fail('simulator: this awk program runs for too long, so it was stopped.', 2); } return null;
      default: for (const k of [...arr(s.n).keys()]) { V[s.v] = read(k); const j = loop(); if (j) return j === 'stop' ? null : j; } return null;
    }
  }
  if (fs != null) V.FS = fs === 't' ? '\t' : escapes(fs);
  for (const [k, v] of vars) V[k] = read(escapes(v));
  let done = false;
  for (const r of rules) if (r.when === 'BEGIN' && !done && run(r.run) === 'exit') done = true;
  const main = rules.filter((r) => !r.when);
  if (!done && rules.some((r) => r.when !== 'BEGIN')) {
    for (const f of files) {
      if (f.set) { V[f.set[0]] = read(escapes(f.set[1])); continue; }
      const text = f.read();
      V.FILENAME = f.name;
      V.FNR = 0;
      if (str(V.RS) !== '\n') plain('another RS in awk');
      const rows = text.split('\n');
      if (rows.at(-1) === '') rows.pop();
      for (const row of rows) {
        load(row);
        V.NR = num(V.NR) + 1;
        V.FNR = num(V.FNR) + 1;
        let j = null;
        for (const r of main) {
          let hit = !r.from;
          if (r.to) { hit = on.has(r) || truth(ev(r.from)); if (hit) { if (truth(ev(r.to))) on.delete(r); else on.add(r); } } else if (r.from) hit = truth(ev(r.from));
          if (!hit) continue;
          if (r.run) j = run(r.run); else out += line + str(V.ORS);
          if (j) break;
        }
        if (j === 'exit') { done = true; break; }
      }
      if (done) break;
    }
  }
  if (!(done && V['?'] === undefined && !rules.some((r) => r.when === 'END'))) for (const r of rules) if (r.when === 'END' && run(r.run) === 'exit') break;
  return { out, code: V['?'] ?? 0 };
}
