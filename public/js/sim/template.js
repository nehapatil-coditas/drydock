// The ways kubectl prints chosen parts of an object: jsonpath, go-template and custom-columns.
import { CmdError } from './vfs.js';

const raise = (m) => { const e = new CmdError(m, 1); e.raw = true; throw e; };
const unquote = (s) => (s[0] === '"' ? s.slice(1, -1).replace(/\\(.)/g, (m, c) => ({ n: '\n', t: '\t' }[c] ?? c)) : s[0] === '`' || s[0] === "'" ? s.slice(1, -1) : s);

// ---- jsonpath

function steps(path) {
  const out = [];
  let i = 0;
  while (i < path.length) {
    if (path[i] === '[') {
      let depth = 0;
      let j = i;
      for (; j < path.length; j++) { if (path[j] === '[') depth++; if (path[j] === ']' && !--depth) break; }
      out.push({ at: path.slice(i + 1, j) });
      i = j + 1;
    } else if (path.startsWith('..', i)) { out.push({ deep: true }); i += 2; if (path[i] === '[') continue; i--; path = `${path.slice(0, i)}.${path.slice(i + 1)}`; } else if (path[i] === '.') i++;
    else { const m = /^(?:\\.|[^.[])+/.exec(path.slice(i)); out.push({ key: m[0].replace(/\\(.)/g, '$1') }); i += m[0].length; }
  }
  return out;
}
const everything = (x) => (x && typeof x === 'object' ? [x, ...Object.values(x).flatMap(everything)] : []);
function walk(list, path) {
  for (const s of steps(path)) {
    if (s.deep) list = list.flatMap(everything);
    else if (s.key === '*' || s.at === '*') list = list.flatMap((x) => (x && typeof x === 'object' ? Object.values(x) : []));
    else if (s.key != null) list = list.map((x) => x?.[s.key]);
    else if (/^\?\(/.test(s.at)) {
      const m = /^\?\(\s*@\.?([^=!<>]*?)\s*(?:(==|!=|>=|<=|>|<)\s*(.+?))?\s*\)$/.exec(s.at) ?? raise(`error: error parsing jsonpath {${path}}, unrecognized filter`);
      const want = m[3] == null ? null : unquote(m[3]);
      list = list.flatMap((x) => (Array.isArray(x) ? x : [])).filter((x) => {
        const v = walk([x], m[1])[0];
        if (!m[2]) return v != null;
        if (v == null) return false;
        const [a, b] = typeof v === 'number' ? [v, Number(want)] : [String(v), want];
        return { '==': a === b, '!=': a !== b, '>': a > b, '<': a < b, '>=': a >= b, '<=': a <= b }[m[2]];
      });
    } else if (/^['"]/.test(s.at)) list = list.map((x) => x?.[s.at.slice(1, -1)]);
    else if (s.at.includes(':')) { const [a, b] = s.at.split(':').map((n) => (n ? Number(n) : undefined)); list = list.flatMap((x) => (Array.isArray(x) ? x.slice(a, b) : [])); } else {
      const n = Number(s.at);
      list = list.map((x) => (Array.isArray(x) && n >= x.length ? raise(`error: error executing jsonpath "{${path}}": Error executing template: array index out of bounds: index ${n}, length ${x.length}. Printing more information for debugging the template:`) : Array.isArray(x) ? x.at(n) : undefined));
    }
    list = list.filter((x) => x !== undefined);
  }
  return list;
}
const show = (x) => (x == null ? '' : typeof x === 'object' ? JSON.stringify(x) : String(x));

export function jsonpath(text, root) {
  const parts = [];
  for (let i = 0; i < text.length;) {
    if (text[i] !== '{') { const e = text.indexOf('{', i); const end = e < 0 ? text.length : e; parts.push({ text: text.slice(i, end) }); i = end; continue; }
    let q = '';
    let j = i + 1;
    for (; j < text.length; j++) { const c = text[j]; if (q) { if (c === '\\') j++; else if (c === q) q = ''; } else if (c === '"' || c === "'") q = c; else if (c === '}') break; }
    if (j >= text.length) raise(`error: error parsing jsonpath ${text}, unclosed action`);
    parts.push({ code: text.slice(i + 1, j).trim() });
    i = j + 1;
  }
  let at = 0;
  const run = (ctx, print) => {
    let out = '';
    while (at < parts.length) {
      const p = parts[at++];
      if (p.text != null) { out += p.text; continue; }
      if (p.code === 'end') return out;
      if (/^range\b/.test(p.code)) {
        const from = at;
        const list = print ? walk([p.code.includes('$') ? root : ctx], p.code.slice(5).trim().replace(/^[$@]/, '')) : [];
        let inner = '';
        let end;
        for (const x of list) { at = from; inner += run(x, true); end = at; }
        if (end == null) { run(ctx, false); end = at; }
        at = end;
        out += inner;
      } else if (/^["']/.test(p.code)) out += unquote(p.code);
      else if (print) out += walk([p.code[0] === '$' ? root : ctx], p.code.replace(/^[$@]/, '')).map(show).join(' ');
    }
    return out;
  };
  // Older habits: .metadata.name without braces works too.
  if (!text.includes('{')) return walk([root], text.replace(/^[$@]/, '')).map(show).join(' ');
  return run(root, true);
}

// ---- custom-columns=NAME:.metadata.name,IMAGE:.spec.containers[0].image

export function columns(spec, objs) {
  const cols = spec.split(',').map((x) => { const i = x.indexOf(':'); if (i < 1 || i === x.length - 1) raise(`error: unexpected custom-columns spec: ${x}, expected <header>:<json-path-expr>`); return [x.slice(0, i), x.slice(i + 1).replace(/^\{|\}$/g, '')]; });
  return [cols.map(([h]) => h), ...objs.map((o) => cols.map(([, p]) => { let v; try { v = walk([o], p); } catch { v = []; } return v.length ? v.map(show).join(',') : '<none>'; }))];
}

// ---- go-template

export function goTemplate(text, root) {
  const parts = text.replaceAll('\\n', '\n').split(/(\{\{-?[\s\S]*?-?\}\})/).map((t, i, all) => (i % 2 ? { code: t.replace(/^\{\{-?|-?\}\}$/g, '').trim() } : { text: (/-\}\}$/.test(all[i - 1] ?? '') ? t.trimStart() : t) }));
  const bad = (m) => raise(`error: error parsing template ${text}, template: output:1: ${m}`);
  let at = 0;
  const words = (s) => s.match(/"(?:\\.|[^"\\])*"|`[^`]*`|\([^()]*\)|[^\s|()]+/g) ?? [];
  const pathOf = (x, p) => p.split('.').filter(Boolean).reduce((v, k) => (v == null ? v : v[k]), x);
  const value = (s, c) => {
    if (/^["`]/.test(s)) return unquote(s);
    if (/^-?\d+$/.test(s)) return Number(s);
    if (s === 'true' || s === 'false') return s === 'true';
    if (s[0] === '(') return pipe(s.slice(1, -1), c);
    if (s === '.') return c.dot;
    if (s[0] === '$') { const [v, ...p] = s.split('.'); return pathOf(v === '$' ? root : c.vars[v] ?? bad(`undefined variable "${v}"`), p.join('.')); }
    if (s[0] === '.') return pathOf(c.dot, s);
    return bad(`function "${s}" not defined`);
  };
  const FN = {
    index: (x, ...k) => k.reduce((v, y) => v?.[y], x), len: (x) => (typeof x === 'object' && x ? Object.keys(x).length : String(x).length), base64decode: (x) => { try { return atob(x ?? ''); } catch { return raise('error: error executing template: illegal base64 data at input byte 0'); } },
    printf: (f, ...a) => { let i = 0; return f.replace(/%[svd]/g, () => show(a[i++])); }, print: (...a) => a.map(show).join(''), println: (...a) => `${a.map(show).join(' ')}\n`, eq: (a, ...b) => b.includes(a), ne: (a, b) => a !== b, not: (a) => !a, and: (...a) => a.find((x) => !x) ?? a.at(-1), or: (...a) => a.find(Boolean) ?? a.at(-1), gt: (a, b) => a > b, lt: (a, b) => a < b, exists: (x, ...k) => k.reduce((v, y) => v?.[y], x) !== undefined,
  };
  function pipe(code, c) {
    let last;
    let first = true;
    for (const one of code.match(/(?:"(?:\\.|[^"\\])*"|`[^`]*`|\([^()]*\)|[^|"`()])+/g) ?? []) {
      const [f, ...a] = words(one.trim());
      if (f == null) return bad('missing value for command');
      const args = [...a.map((x) => value(x, c)), ...(first ? [] : [last])];
      last = Object.hasOwn(FN, f) ? FN[f](...args) : value(f, c);
      first = false;
    }
    return last;
  }
  function run(c, print) {
    let out = '';
    while (at < parts.length) {
      const p = parts[at++];
      if (p.text != null) { if (print) out += p.text; continue; }
      const code = p.code;
      if (code === 'end' || /^else\b/.test(code)) return { out, stop: code };
      const range = /^range\s+(?:(\$\w+)\s*(?:,\s*(\$\w+)\s*)?:=\s*)?([\s\S]+)$/.exec(code);
      const cond = /^(if|with)\s+([\s\S]+)$/.exec(code);
      if (range) {
        const v = print ? pipe(range[3], c) : null;
        const list = v && typeof v === 'object' ? (Array.isArray(v) ? v.map((x, i) => [i, x]) : Object.keys(v).sort().map((k) => [k, v[k]])) : [];
        const from = at;
        let end = null;
        for (const [k, x] of list) {
          at = from;
          const vars = { ...c.vars };
          if (range[2]) { vars[range[1]] = k; vars[range[2]] = x; } else if (range[1]) vars[range[1]] = x;
          const r = run({ dot: x, vars }, true);
          out += r.out;
          if (r.stop !== 'end') run(c, false);
          end = at;
        }
        if (end == null) { at = from; const r = run(c, false); if (r.stop !== 'end') out += run(c, print).out; }
      } else if (cond) {
        const v = print ? pipe(cond[2], c) : null;
        const yes = print && !!v && !(typeof v === 'object' && !Object.keys(v).length);
        const r = run(cond[1] === 'with' ? { ...c, dot: v } : c, yes);
        if (yes) out += r.out;
        if (r.stop === 'else') { const e = run(c, print && !yes); if (!yes) out += e.out; } else if (r.stop && r.stop !== 'end') bad('else if is real, but this site does not simulate it');
      } else if (/^\$\w+\s*:=/.test(code)) { const [n, ...r] = code.split(':='); c.vars[n.trim()] = pipe(r.join(':=').trim(), c); } else if (print && !code.startsWith('/*')) { const v = pipe(code, c); out += v === undefined || v === null ? '<no value>' : typeof v === 'object' ? goShow(v) : String(v); }
    }
    return { out, stop: null };
  }
  const goShow = (v) => (v && typeof v === 'object' ? (Array.isArray(v) ? `[${v.map(goShow).join(' ')}]` : `map[${Object.keys(v).sort().map((k) => `${k}:${goShow(v[k])}`).join(' ')}]`) : String(v));
  const r = run({ dot: root, vars: {} }, true);
  if (r.stop) bad(`unexpected {{${r.stop}}}`);
  return r.out;
}
