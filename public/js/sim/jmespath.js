// JMESPath, the language of the --query option. Follows the Python library inside the AWS CLI, with its error texts.
export class JmesError extends Error { constructor(message, when) { super(message); this.when = when; } }

const spot = (text, n) => `"${text}"\n${' '.repeat(n + 1)}^`;
const early = (m) => new JmesError(m, 'parse');
const incomplete = (text) => early(`Invalid jmespath expression: Incomplete expression:\n${spot(text, text.length)}`);
const lexical = (text, at, m) => early(`Bad jmespath expression: ${m}:\n${text}\n${' '.repeat(at)}^`);

const SIMPLE = { '.': 'dot', '*': 'star', ']': 'rbracket', ',': 'comma', ':': 'colon', '@': 'current', '(': 'lparen', ')': 'rparen', '{': 'lbrace', '}': 'rbrace' };
const PAIRS = { '[': [['[]', 'flatten'], ['[?', 'filter'], ['[', 'lbracket']], '|': [['||', 'or'], ['|', 'pipe']], '&': [['&&', 'and'], ['&', 'expref']], '<': [['<=', 'lte'], ['<', 'lt']], '>': [['>=', 'gte'], ['>', 'gt']], '!': [['!=', 'ne'], ['!', 'not']] };

function lex(text) {
  const out = [];
  let i = 0;
  const quoted = (q) => {
    let j = i + 1;
    while (j < text.length && text[j] !== q) j += text[j] === '\\' ? 2 : 1;
    if (j >= text.length) throw lexical(text, i, `Unclosed ${q} delimiter`);
    return text.slice(i + 1, j);
  };
  while (i < text.length) {
    const c = text[i];
    const at = i;
    const push = (type, value, len) => { out.push({ type, value, at }); i += len; };
    const word = /^[A-Za-z_]\w*/.exec(text.slice(i, i + 200)) ? /[A-Za-z_]\w*/y : null;
    if (word) { word.lastIndex = i; const v = word.exec(text)[0]; push('unquoted_identifier', v, v.length); }
    else if (/\s/.test(c)) i++;
    else if (Object.hasOwn(SIMPLE, c)) push(SIMPLE[c], c, 1);
    else if (Object.hasOwn(PAIRS, c)) { const [v, type] = PAIRS[c].find(([p]) => text.startsWith(p, i)); push(type, v, v.length); }
    else if (/\d/.test(c)) { const v = /^\d+/.exec(text.slice(i))[0]; push('number', Number(v), v.length); }
    else if (c === '-') { const v = /^-\d+/.exec(text.slice(i))?.[0]; if (!v) throw lexical(text, i, "Unknown token '-'"); push('number', Number(v), v.length); }
    else if (c === "'") { const v = quoted("'"); push('literal', v.replace(/\\'/g, "'"), v.length + 2); }
    else if (c === '"') { const v = quoted('"'); let s; try { s = JSON.parse(`"${v}"`); } catch { throw lexical(text, i, 'Invalid string'); } push('quoted_identifier', s, v.length + 2); }
    else if (c === '`') { const v = quoted('`'); const raw = v.replace(/\\`/g, '`').trimStart(); let x; try { x = JSON.parse(raw); } catch { try { x = JSON.parse(`"${raw}"`); } catch { throw lexical(text, i, `Bad token ${raw}`); } } push('literal', x, v.length + 2); }
    else if (c === '=') { if (text[i + 1] !== '=') throw lexical(text, i + 1 >= text.length ? i : i, "Unknown token '='"); push('eq', '==', 2); }
    else throw lexical(text, i, `Unknown token ${c}`);
  }
  out.push({ type: 'eof', value: '', at: text.length });
  return out;
}

const POWER = { pipe: 1, or: 2, and: 3, eq: 5, gt: 5, lt: 5, gte: 5, lte: 5, ne: 5, flatten: 9, star: 20, filter: 21, dot: 40, not: 45, lbrace: 50, lbracket: 55, lparen: 60 };
const power = (t) => POWER[t.type] ?? 0;
const COMPARE = new Set(['eq', 'ne', 'lt', 'gt', 'lte', 'gte']);
const DEEP = 100; // longest nesting that is accepted

function parse(text) {
  const toks = lex(text);
  let p = 0;
  let depth = 0;
  const cur = () => toks[p];
  const peek = (n) => toks[Math.min(p + n, toks.length - 1)];
  const fail = (t, why) => { throw t.type === 'eof' ? incomplete(text) : early(`${why}: Parse error at column ${t.at}, token "${t.value}" (${t.type.toUpperCase()}), for expression:\n${spot(text, t.at)}`); };
  const list = (types) => (types.length > 1 ? `[${types.map((x) => `'${x}'`).join(', ')}]` : types[0]);
  const expect = (...types) => { const t = cur(); if (!types.includes(t.type)) fail(t, `Expecting: ${list(types)}, got: ${t.type}`); p++; return t; };

  function expr(bp = 0) {
    if (++depth > DEEP) throw early('the expression is nested too deeply');
    const t = toks[p++] ?? toks.at(-1);
    let left = nud(t);
    while (bp < power(cur())) { const op = cur(); p++; left = led(op, left); }
    depth--;
    return left;
  }
  function nud(t) {
    switch (t.type) {
      case 'literal': return { k: 'literal', v: t.value };
      case 'unquoted_identifier': return { k: 'field', v: t.value };
      case 'quoted_identifier': if (cur().type === 'lparen') fail(cur(), 'Quoted identifier not allowed for function names.'); return { k: 'field', v: t.value };
      case 'star': return { k: 'values', a: { k: 'me' }, b: cur().type === 'rbracket' ? { k: 'me' } : after(POWER.star) };
      case 'filter': return led(t, { k: 'me' });
      case 'lbrace': return hash();
      case 'lparen': { const e = expr(); expect('rparen'); return e; }
      case 'flatten': return { k: 'each', a: { k: 'flat', a: { k: 'me' } }, b: after(POWER.flatten) };
      case 'not': return { k: 'not', a: expr(POWER.not) };
      case 'lbracket':
        if (['number', 'colon'].includes(cur().type)) return index({ k: 'me' });
        if (cur().type === 'star' && peek(1).type === 'rbracket') { p += 2; return { k: 'each', a: { k: 'me' }, b: after(POWER.star) }; }
        return many();
      case 'current': return { k: 'me' };
      case 'expref': return { k: 'ref', a: expr(POWER.expref) };
      default: return fail(t, 'invalid token');
    }
  }
  function led(t, left) {
    switch (t.type) {
      case 'dot': if (cur().type === 'star') { p++; return { k: 'values', a: left, b: after(POWER.star) }; } return { k: 'sub', a: left, b: afterDot(POWER.dot) };
      case 'pipe': return { k: 'pipe', a: left, b: expr(POWER.pipe) };
      case 'or': return { k: 'or', a: left, b: expr(POWER.or) };
      case 'and': return { k: 'and', a: left, b: expr(POWER.and) };
      case 'lparen': {
        if (left.k !== 'field') fail(toks[p - 2], `Invalid function name '${toks[p - 2].value}'`);
        const args = [];
        while (cur().type !== 'rparen') { args.push(expr()); if (cur().type === 'comma') expect('comma'); }
        expect('rparen');
        return { k: 'call', name: left.v, args };
      }
      case 'filter': { const test = expr(); expect('rbracket'); return { k: 'filter', a: left, test, b: cur().type === 'flatten' ? { k: 'me' } : after(POWER.filter) }; }
      case 'flatten': return { k: 'each', a: { k: 'flat', a: left }, b: after(POWER.flatten) };
      case 'lbracket':
        if (['number', 'colon'].includes(cur().type)) return index(left);
        expect('star'); expect('rbracket');
        return { k: 'each', a: left, b: after(POWER.star) };
      default: if (COMPARE.has(t.type)) return { k: 'cmp', op: t.type, a: left, b: expr(POWER[t.type]) }; return fail(t, 'invalid token');
    }
  }
  function index(left) {
    if (cur().type !== 'colon' && peek(1).type !== 'colon') { const n = expect('number').value; expect('rbracket'); return { k: 'at', a: left, n }; }
    const part = [null, null, null];
    let i = 0;
    while (cur().type !== 'rbracket' && i < 3) { const t = cur(); if (t.type === 'colon') { if (++i === 3) fail(t, 'syntax error'); p++; } else if (t.type === 'number') { part[i] = t.value; p++; } else fail(t, 'syntax error'); }
    expect('rbracket');
    return { k: 'each', a: { k: 'slice', a: left, part }, b: after(POWER.star) };
  }
  // What a projection does with each element.
  function after(bp) {
    const t = cur();
    if (power(t) < 10) return { k: 'me' };
    if (t.type === 'lbracket' || t.type === 'filter') return expr(bp);
    if (t.type === 'dot') { p++; return afterDot(bp); }
    return fail(t, 'syntax error');
  }
  function afterDot(bp) {
    const t = cur();
    if (['quoted_identifier', 'unquoted_identifier', 'star'].includes(t.type)) return expr(bp);
    if (t.type === 'lbracket') { p++; return many(); }
    if (t.type === 'lbrace') { p++; return hash(); }
    return fail(t, `Expecting: ['quoted_identifier', 'unquoted_identifier', 'lbracket', 'lbrace'], got: ${t.type}`);
  }
  function many() { const items = []; for (;;) { items.push(expr()); if (cur().type === 'rbracket') break; expect('comma'); } expect('rbracket'); return { k: 'list', items }; }
  function hash() { const pairs = []; for (;;) { const key = expect('quoted_identifier', 'unquoted_identifier').value; expect('colon'); pairs.push([key, expr()]); if (cur().type === 'comma') expect('comma'); else if (cur().type === 'rbrace') { p++; break; } else expect('comma', 'rbrace'); } return { k: 'hash', pairs }; }

  const tree = expr();
  if (cur().type !== 'eof') fail(cur(), `Unexpected token: ${cur().value}`);
  return tree;
}

// ---- running it ---------------------------------------------------------------------------------

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const falsy = (x) => x === null || x === false || x === '' || (Array.isArray(x) && !x.length) || (isObj(x) && !Object.keys(x).length);
const same = (a, b) => { if (a === b) return true; if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => same(x, b[i])); if (isObj(a) && isObj(b)) { const k = Object.keys(a); return k.length === Object.keys(b).length && k.every((x) => Object.hasOwn(b, x) && same(a[x], b[x])); } return false; };
const typeOf = (x) => (x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x);
const order = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// A value as Python writes it, because the error messages show it that way.
export const python = (x) => (x === null ? 'None' : x === true ? 'True' : x === false ? 'False' : typeof x === 'string' ? (x.includes("'") && !x.includes('"') ? `"${x}"` : `'${x.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`) : Array.isArray(x) ? `[${x.map(python).join(', ')}]` : isObj(x) ? `{${Object.entries(x).map(([k, v]) => `${python(k)}: ${python(v)}`).join(', ')}}` : String(x));
const pyType = (x) => ({ null: 'NoneType', string: 'str', boolean: 'bool', array: 'list', object: 'dict' }[typeOf(x)] ?? (Number.isInteger(x) ? 'int' : 'float'));

const late = (m) => new JmesError(m, 'run');
const wrong = (name, x, types, got) => late(`In function ${name}(), invalid type for value: ${typeof x === 'string' ? x : python(x)}, expected one of: [${types.map((t) => `'${t}'`).join(', ')}], received: "${got ?? typeOf(x)}"`);
const by = (name, rows, ref) => rows.map((x) => { const k = run(ref.ref, x); if (!['string', 'number'].includes(typeOf(k))) throw wrong(name, x, ['string', 'number'], typeOf(k)); return [k, x]; });
const text = (x) => (typeof x === 'string' ? x : JSON.stringify(x));
const NS = [['array-number', 'array-string']];
const FNS = {
  abs: [[['number']], Math.abs],
  avg: [[['array-number']], (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null)],
  ceil: [[['number']], Math.ceil],
  contains: [[['array', 'string'], null], (a, x) => (typeof a === 'string' ? typeof x === 'string' && a.includes(x) : a.some((y) => same(x, y)))],
  ends_with: [[['string'], ['string']], (a, b) => a.endsWith(b)],
  floor: [[['number']], Math.floor],
  join: [[['string'], ['array-string']], (sep, a) => a.join(sep)],
  keys: [[['object']], Object.keys],
  length: [[['string', 'array', 'object']], (x) => (isObj(x) ? Object.keys(x).length : x.length)],
  map: [[['expref'], ['array']], (f, a) => a.map((x) => run(f.ref, x))],
  max: [NS, (a) => (a.length ? a.reduce((m, x) => (x > m ? x : m)) : null)],
  max_by: [[['array'], ['expref']], (a, f) => (a.length ? by('max_by', a, f).reduce((m, x) => (x[0] > m[0] ? x : m))[1] : null)],
  merge: [null, (...a) => Object.assign({}, ...a)],
  min: [NS, (a) => (a.length ? a.reduce((m, x) => (x < m ? x : m)) : null)],
  min_by: [[['array'], ['expref']], (a, f) => (a.length ? by('min_by', a, f).reduce((m, x) => (x[0] < m[0] ? x : m))[1] : null)],
  not_null: [null, (...a) => a.find((x) => x !== null) ?? null],
  reverse: [[['array', 'string']], (a) => (typeof a === 'string' ? [...a].reverse().join('') : [...a].reverse())],
  sort: [NS, (a) => [...a].sort(order)],
  sort_by: [[['array'], ['expref']], (a, f) => by('sort_by', a, f).sort((x, y) => order(x[0], y[0])).map((x) => x[1])],
  starts_with: [[['string'], ['string']], (a, b) => a.startsWith(b)],
  sum: [[['array-number']], (a) => a.reduce((s, x) => s + x, 0)],
  to_array: [[null], (x) => (Array.isArray(x) ? x : [x])],
  to_number: [[null], (x) => (typeof x === 'number' ? x : typeof x === 'string' && /^\s*[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?\s*$/i.test(x) ? Number(x) : null)],
  to_string: [[null], text],
  type: [[null], typeOf],
  values: [[['object']], Object.values],
};
function call(name, args) {
  if (!Object.hasOwn(FNS, name)) throw late(`Unknown function: ${name}()`);
  const [sig, f] = FNS[name];
  if (!sig && !args.length) throw late(`Expected at least 1 argument for function ${name}(), received 0`);
  if (sig && args.length !== sig.length) throw late(`Expected ${sig.length} argument${sig.length === 1 ? '' : 's'} for function ${name}(), received ${args.length}`);
  args.forEach((x, i) => {
    const want = sig ? sig[i] : name === 'merge' ? ['object'] : null;
    const got = x?.ref ? 'expref' : typeOf(x);
    if (!want) return;
    if (got === 'expref' ? !want.includes('expref') : !want.some((t) => t.split('-')[0] === got)) throw wrong(name, got === 'expref' ? 'expression' : x, want, got);
    const inner = want.filter((t) => t.includes('-')).map((t) => t.split('-')[1]);
    if (inner.length && x.length) { const first = inner.includes(typeOf(x[0])) ? [typeOf(x[0])] : inner; for (const y of x) if (!first.includes(typeOf(y))) throw wrong(name, y, want, pyType(y)); }
  });
  return f(...args);
}
function slice(a, [from, to, step]) {
  const s = step ?? 1;
  if (s === 0) throw late('slice step cannot be zero');
  const n = a.length;
  const fix = (x, lo, hi) => (x < 0 ? Math.max(lo, x + n) : Math.min(hi, x));
  const out = [];
  if (s > 0) for (let i = from == null ? 0 : fix(from, 0, n), end = to == null ? n : fix(to, 0, n); i < end; i += s) out.push(a[i]);
  else for (let i = from == null ? n - 1 : fix(from, -1, n - 1), end = to == null ? -1 : fix(to, -1, n - 1); i > end; i += s) out.push(a[i]);
  return out;
}
const each = (rows, node) => (rows ? rows.map((x) => run(node, x)).filter((x) => x !== null) : null);
function run(n, x) {
  switch (n.k) {
    case 'me': return x;
    case 'literal': return n.v;
    case 'field': return isObj(x) && Object.hasOwn(x, n.v) ? x[n.v] ?? null : null;
    case 'sub': case 'pipe': return run(n.b, run(n.a, x));
    case 'at': { const a = run(n.a, x); return Array.isArray(a) ? a.at(n.n) ?? null : null; }
    case 'slice': { const a = run(n.a, x); return Array.isArray(a) ? slice(a, n.part) : null; }
    case 'flat': { const a = run(n.a, x); return Array.isArray(a) ? a.flatMap((y) => y) : null; }
    case 'each': { const a = run(n.a, x); return Array.isArray(a) ? each(a, n.b) : null; }
    case 'values': { const a = run(n.a, x); return isObj(a) ? each(Object.values(a), n.b) : null; }
    case 'filter': { const a = run(n.a, x); return Array.isArray(a) ? each(a.filter((y) => !falsy(run(n.test, y))), n.b) : null; }
    case 'list': return x === null ? null : n.items.map((e) => run(e, x));
    case 'hash': return x === null ? null : Object.fromEntries(n.pairs.map(([k, e]) => [k, run(e, x)]));
    case 'or': { const a = run(n.a, x); return falsy(a) ? run(n.b, x) : a; }
    case 'and': { const a = run(n.a, x); return falsy(a) ? a : run(n.b, x); }
    case 'not': return falsy(run(n.a, x));
    case 'ref': return { ref: n.a };
    case 'call': return call(n.name, n.args.map((e) => run(e, x)));
    default: {
      const [a, b] = [run(n.a, x), run(n.b, x)];
      if (n.op === 'eq') return same(a, b);
      if (n.op === 'ne') return !same(a, b);
      if (typeof a !== typeof b || !['number', 'string'].includes(typeof a)) return null;
      return { lt: a < b, gt: a > b, lte: a <= b, gte: a >= b }[n.op];
    }
  }
}

// Checks the expression at once and returns a function that applies it to data.
export function compile(expression) {
  if (!expression) throw incomplete('');
  const tree = parse(expression);
  return (data) => { const r = run(tree, data); if (r?.ref) throw late('Encountered unrecognized type in JSON encoder.'); return r; };
}
export const search = (expression, data) => compile(expression)(data);
