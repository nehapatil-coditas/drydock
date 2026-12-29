// Shell grammar: quoting, variables, pipes, redirects, heredocs and command lists.

export class ShellError extends Error {}

const OPS = ['&&', '||', '2>&1', '&>', '2>>', '2>', '>>', '<<', '>', '<', '|', ';', '&'];

// Words are lists of parts: { t: text, q: null | "'" | '"' }
export function tokenize(src) {
  const out = [];
  const pendingDocs = [];
  let word = null;
  let i = 0;
  const part = (t, q) => {
    word ??= [];
    const last = word[word.length - 1];
    if (last && last.q === q && q !== '"') last.t += t;
    else word.push({ t, q });
  };
  const flush = () => { if (word) { out.push({ word }); word = null; } };

  while (i < src.length) {
    const c = src[i];
    if (c === '\n') {
      flush();
      i++;
      while (pendingDocs.length) {
        const doc = pendingDocs.shift();
        const lines = [];
        let closed = false;
        while (i < src.length) {
          let end = src.indexOf('\n', i);
          if (end < 0) end = src.length;
          const line = src.slice(i, end);
          i = end + 1;
          if (line.trim() === doc.delim) { closed = true; break; }
          lines.push(line);
        }
        if (!closed) throw new ShellError(`warning: here-document delimited by end-of-file (wanted \`${doc.delim}')`);
        doc.tok.body = [{ t: lines.length ? lines.join('\n') + '\n' : '', q: doc.raw ? "'" : '"' }];
      }
      out.push({ op: ';' });
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') { flush(); i++; continue; }
    if (c === '#' && !word) { while (i < src.length && src[i] !== '\n') i++; continue; }
    if (c === '\\') {
      if (src[i + 1] === '\n') { i += 2; continue; }
      if (i + 1 >= src.length) throw new ShellError('syntax error: unexpected end of file');
      part(src[i + 1], "'");
      i += 2;
      continue;
    }
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      if (end < 0) throw new ShellError("unexpected EOF while looking for matching `''");
      part(src.slice(i + 1, end), "'");
      i = end + 1;
      continue;
    }
    if (c === '"') {
      let t = '';
      let j = i + 1;
      let depth = 0;
      for (; j < src.length; j++) {
        const d = src[j];
        if (d === '\\' && !depth && '"\\$`'.includes(src[j + 1] ?? ' ')) {
          t += src[j + 1] === '$' ? '\u0001' : src[j + 1];
          j++;
          continue;
        }
        if (d === '$' && src[j + 1] === '(') depth++;
        else if (d === ')' && depth) depth--;
        else if (d === '"' && !depth) break;
        t += d;
      }
      if (j >= src.length) throw new ShellError('unexpected EOF while looking for matching `"\'');
      part(t, '"');
      i = j + 1;
      continue;
    }
    if (c === '$' && src[i + 1] === '(') {
      const end = closeParen(src, i + 1);
      part(src.slice(i, end + 1), null);
      i = end + 1;
      continue;
    }
    if (c === '$' && src[i + 1] === '{') {
      const end = src.indexOf('}', i);
      if (end < 0) throw new ShellError('unexpected EOF while looking for matching `}\'');
      part(src.slice(i, end + 1), null);
      i = end + 1;
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i) && !(o[0] === '2' && word));
    if (op) {
      flush();
      const tok = { op };
      out.push(tok);
      i += op.length;
      if (op === '<<') {
        const m = /^-?\s*(['"]?)([A-Za-z_]\w*)\1/.exec(src.slice(i));
        if (!m) throw new ShellError("syntax error near unexpected token `newline'");
        i += m[0].length;
        pendingDocs.push({ tok, delim: m[2], raw: !!m[1] });
      }
      continue;
    }
    part(c, null);
    i++;
  }
  flush();
  if (pendingDocs.length) throw new ShellError(`warning: here-document delimited by end-of-file (wanted \`${pendingDocs[0].delim}')`);
  return out;
}

function closeParen(src, open) {
  let depth = 0;
  let q = null;
  for (let i = open; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === q) q = null; continue; }
    if (c === "'" || c === '"') q = c;
    else if (c === '(') depth++;
    else if (c === ')' && --depth === 0) return i;
  }
  throw new ShellError('unexpected EOF while looking for matching `)\'');
}

// Returns [{ op: ';' | '&&' | '||', pipeline: [{ words, redirs }] }]
export function parse(src) {
  const toks = tokenize(src);
  const list = [];
  let op = ';';
  let pipeline = [];
  let cmd = { words: [], redirs: [] };
  const endCmd = (needed) => {
    if (cmd.words.length || cmd.redirs.length) pipeline.push(cmd);
    else if (needed) throw new ShellError(`syntax error near unexpected token \`${needed}'`);
    cmd = { words: [], redirs: [] };
  };
  const endPipe = (next, strict) => {
    endCmd(strict || (pipeline.length ? next : null));
    if (pipeline.length) list.push({ op, pipeline });
    pipeline = [];
    op = next;
  };
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i];
    if (t.word) {
      const [part] = t.word;
      if (!cmd.words.length && part && !part.q && /^[()]/.test(part.t)) throw new ShellError(part.t[0] === ')' ? "syntax error near unexpected token `)'" : 'simulator: ( ) for a subshell is real shell, but this site does not simulate it.');
      cmd.words.push(t.word);
      continue;
    }
    if (t.op === '|') { endCmd('|'); if (i === toks.length - 1) throw new ShellError('syntax error: unexpected end of file'); }
    else if (t.op === '&&' || t.op === '||') endPipe(t.op, t.op);
    else if (t.op === ';' || t.op === '&') { if (cmd.words.length || cmd.redirs.length || pipeline.length) endPipe(';'); }
    else if (t.op === '2>&1') cmd.redirs.push({ op: t.op });
    else if (t.op === '<<') cmd.redirs.push({ op: '<<', body: t.body });
    else {
      const target = toks[++i];
      if (!target?.word) throw new ShellError("syntax error near unexpected token `newline'");
      cmd.redirs.push({ op: t.op, word: target.word });
    }
  }
  const dangling = op !== ';' && !cmd.words.length && !pipeline.length;
  if (dangling) throw new ShellError('syntax error: unexpected end of file');
  endPipe('newline');
  return list;
}

// env: { get(name), sub(cmd), glob(pattern), home }
export function expandWord(word, env) {
  let fields = [''];
  let quoted = false;
  let globbable = false;
  const push = (s) => { fields[fields.length - 1] += s; };
  word.forEach((p, idx) => {
    if (p.q === "'") { quoted = true; push(p.t); return; }
    let t = p.t;
    if (!p.q && idx === 0 && (t === '~' || t.startsWith('~/'))) t = env.home + t.slice(1);
    if (p.q === '"') { quoted = true; push(expandText(t, env).replaceAll('\u0001', '$')); return; }
    if (/[*?[]/.test(t)) globbable = true;
    const isAssign = idx === 0 && /^\w+=/.test(t);
    const chunks = splitVars(t);
    for (const ch of chunks) {
      if (!ch.v) { push(ch.t); continue; }
      const val = expandText(ch.t, env);
      if (isAssign) { push(val); continue; }
      const bits = val.split(/\s+/);
      bits.forEach((b, k) => { if (k) fields.push(''); push(b); });
    }
  });
  if (!quoted) fields = fields.filter((f) => f !== '');
  if (globbable && !quoted) {
    return fields.flatMap((f) => {
      if (!/[*?[]/.test(f)) return [f];
      const hits = env.glob(f);
      return hits.length ? hits : [f];
    });
  }
  return fields;
}

function splitVars(t) {
  const out = [];
  let last = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] !== '$') continue;
    let end = -1;
    if (t[i + 1] === '(') end = closeParen(t, i + 1) + 1;
    else {
      const m = /^\$(\{[^}]*\}|\w+|\?)/.exec(t.slice(i));
      if (m) end = i + m[0].length;
    }
    if (end < 0) continue;
    if (i > last) out.push({ t: t.slice(last, i) });
    out.push({ t: t.slice(i, end), v: true });
    last = end;
    i = end - 1;
  }
  if (last < t.length) out.push({ t: t.slice(last) });
  return out;
}

export function expandText(t, env) {
  return splitVars(t).map((ch) => {
    if (!ch.v) return ch.t;
    if (ch.t.startsWith('$(')) return env.sub(ch.t.slice(2, -1)).replace(/\n+$/, '');
    const name = ch.t.replace(/^\$\{?|\}$/g, '');
    const m = /^(\w+):-(.*)$/.exec(name);
    if (m) return env.get(m[1]) || m[2];
    return env.get(name) ?? '';
  }).join('');
}

export const quote = (args) => args
  .map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replaceAll("'", `'\\''`)}'`))
  .join(' ');

export function splitArgs(src) {
  return tokenize(src).filter((t) => t.word).map((t) => t.word.map((p) => p.t).join(''));
}

// getopt('-n web --tail=5 x', 'n tail') -> { f: { n: 'web', tail: '5' }, all, _: ['x'] }
export function getopt(args, valued = '') {
  const vals = new Set(valued.split(' ').filter(Boolean));
  const f = {};
  const all = {};
  const _ = [];
  const set = (k, v) => { f[k] = v; (all[k] ??= []).push(v); };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { _.push(...args.slice(i + 1)); break; }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      const k = a.slice(2, eq < 0 ? undefined : eq);
      if (eq >= 0) set(k, a.slice(eq + 1));
      else if (vals.has(k)) set(k, args[++i] ?? '');
      else set(k, true);
    } else if (/^-[A-Za-z]/.test(a)) {
      for (let j = 1; j < a.length; j++) {
        const k = a[j];
        if (vals.has(k)) {
          let v = a.slice(j + 1);
          if (!v) v = args[++i] ?? '';
          set(k, v.replace(/^=/, ''));
          break;
        }
        set(k, true);
      }
    } else _.push(a);
  }
  return { f, all, _ };
}
