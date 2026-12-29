// Runs the small part of JavaScript that the Lambda lessons use: strings, templates, objects, event, process.env,
// console.log, waiting with setTimeout, and the S3 commands. It never evaluates code, it only reads it.

const NOPE = Symbol('unknown');

// A tiny expression reader. Returns the value, or throws NOPE for anything it does not know.
function evaluate(src, scope) {
  let i = 0;
  const ws = () => { while (/\s/.test(src[i] ?? '')) i++; };
  const eat = (t) => { ws(); if (!src.startsWith(t, i)) return false; i += t.length; return true; };
  const must = (t) => { if (!eat(t)) throw NOPE; };
  const text = (q) => {
    let out = '';
    while (i < src.length && src[i] !== q) {
      if (src[i] === '\\') { out += src[i + 1] === 'n' ? '\n' : src[i + 1] ?? ''; i += 2; }
      else if (q === '`' && src.startsWith('${', i)) { i += 2; const v = whole(); must('}'); out += typeof v === 'object' && v ? '[object Object]' : String(v); }
      else out += src[i++];
    }
    if (src[i++] !== q) throw NOPE;
    return out;
  };
  const single = () => {
    ws();
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') { i++; return text(c); }
    const n = /^\d+(\.\d+)?/.exec(src.slice(i));
    if (n) { i += n[0].length; return Number(n[0]); }
    if (eat('(')) { const v = whole(); must(')'); return v; }
    if (eat('{')) {
      const o = {};
      while (!eat('}')) {
        ws();
        const k = /^(?:([A-Za-z_$][\w$]*)|'([^']*)'|"([^"]*)")/.exec(src.slice(i));
        if (!k) throw NOPE;
        i += k[0].length;
        const name = k[1] ?? k[2] ?? k[3];
        const v = eat(':') ? whole() : lookup([name]);
        Object.defineProperty(o, name, { value: v, enumerable: true, configurable: true, writable: true });
        if (!eat(',')) { must('}'); break; }
      }
      return o;
    }
    if (eat('JSON.stringify(')) { const v = whole(); must(')'); return JSON.stringify(v); }
    const p = /^[A-Za-z_$][\w$]*(\??\.[A-Za-z_$][\w$]*)*/.exec(src.slice(i));
    if (!p) throw NOPE;
    i += p[0].length;
    if (src[i] === '(') throw NOPE;
    return lookup(p[0].split(/\??\./));
  };
  const lookup = (path) => {
    if (path[0] === 'true' || path[0] === 'false') return path[0] === 'true';
    if (path[0] === 'null') return null;
    if (path[0] === 'undefined') return undefined;
    if (!Object.hasOwn(scope, path[0])) throw NOPE;
    return path.reduce((v, k) => (v != null && typeof v === 'object' && Object.hasOwn(v, k) ? v[k] : k === 'length' && typeof v === 'string' ? v.length : undefined), scope);
  };
  const whole = () => {
    let v = single();
    for (;;) {
      if (eat('??')) { const r = single(); v = v ?? r; }
      else if (eat('||')) { const r = single(); v = v || r; }
      else if (eat('+')) { const r = single(); v = typeof v === 'number' && typeof r === 'number' ? v + r : String(v) + String(r); }
      else return v;
    }
  };
  const v = whole();
  ws();
  if (i < src.length) throw NOPE;
  return v;
}

const until = (s, at, open, close) => { let d = 0; for (let i = at; i < s.length; i++) { if (s[i] === open) d++; if (s[i] === close && !--d) return i; } return -1; };

// Splits the body into statements at top level semicolons and line ends that close an expression.
function statements(body) {
  const out = [];
  let d = 0;
  let q = null;
  let from = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (q) { if (c === '\\') i++; else if (c === q) q = null; continue; }
    if (c === "'" || c === '"' || c === '`') q = c;
    else if ('([{'.includes(c)) d++;
    else if (')]}'.includes(c)) d--;
    else if (c === ';' && !d) { out.push(body.slice(from, i)); from = i + 1; }
  }
  out.push(body.slice(from));
  return out.map((s) => s.trim()).filter(Boolean);
}

export function runHandler(fn, event, s3) {
  const { attrs, code } = fn;
  const log = [];
  let ms = 12;
  const fail = (errorType, errorMessage) => { log.push(`ERROR  ${errorType}: ${errorMessage}`); return { log, ms, error: { errorType, errorMessage } }; };
  const [file, name] = attrs.handler.split('.');
  const src = (Object.entries(code).find(([f]) => f === `${file}.mjs` || f === `${file}.js`)?.[1] ?? '').replace(/^\s*\/\/.*$/gm, '');
  if (!src) return fail('Runtime.ImportModuleError', `Error: Cannot find module '${file}'`);
  const head = new RegExp(`export\\s+const\\s+${name.replace(/\W/g, '')}\\s*=\\s*async\\s*\\(\\s*(\\w*)[^)]*\\)\\s*=>\\s*\\{`).exec(src);
  if (!head) return fail('Runtime.HandlerNotFound', `${attrs.handler} is undefined or not exported`);
  const open = head.index + head[0].length - 1;
  const end = until(src, open, '{', '}');
  if (end < 0) return fail('Runtime.UserCodeSyntaxError', 'SyntaxError: Unexpected end of input');
  const scope = { [head[1] || 'event']: event, process: { env: { ...attrs.environment, AWS_REGION: 'eu-west-1' } } };
  const limit = attrs.timeout * 1000;
  const who = `arn:aws:sts::000000000000:assumed-role/${attrs.role.split('/').pop()}/${attrs.function_name}`;
  try {
    for (const s of statements(src.slice(open + 1, end))) {
      const wait = /setTimeout\([^,]+,\s*(\d+)\s*\)/.exec(s);
      const cmd = /new\s+(Get|Put)ObjectCommand\(/.exec(s);
      if (wait) { ms += Number(wait[1]); if (ms > limit) { ms = limit; return { ...fail('Sandbox.Timedout', `RequestId: Error: Task timed out after ${attrs.timeout}.00 seconds`), timedOut: true }; } continue; }
      if (cmd) {
        const at = cmd.index + cmd[0].length - 1;
        const p = evaluate(s.slice(at + 1, until(s, at, '(', ')')), scope);
        ms += 48;
        if (!p.Bucket) return fail('Error', 'No value provided for input HTTP label: Bucket.');
        const arn = `arn:aws:s3:::${p.Bucket}/${p.Key}`;
        if (!s3.has(p.Bucket)) return fail('NoSuchBucket', 'The specified bucket does not exist');
        if (!s3.can(`s3:${cmd[1]}Object`, arn)) return fail('AccessDenied', `User: ${who} is not authorized to perform: s3:${cmd[1]}Object on resource: "${arn}" because no identity-based policy allows the s3:${cmd[1]}Object action`);
        if (cmd[1] === 'Put') s3.put(p.Bucket, String(p.Key), String(p.Body ?? ''));
        else if (s3.read(p.Bucket, String(p.Key)) == null) return fail('NoSuchKey', 'The specified key does not exist.');
        continue;
      }
      const say = /^console\.log\(([\s\S]*)\)$/.exec(s);
      if (say) { const v = evaluate(say[1], scope); log.push(`INFO  ${typeof v === 'object' ? JSON.stringify(v) : v}`); continue; }
      const set = /^(?:const|let)\s+(\w+)\s*=\s*([\s\S]+)$/.exec(s);
      if (set) { scope[set[1]] = evaluate(set[2], scope); continue; }
      const err = /^throw new Error\(([\s\S]*)\)$/.exec(s);
      if (err) return fail('Error', String(evaluate(err[1], scope)));
      const ret = /^return\b([\s\S]*)$/.exec(s);
      if (ret) return { log, ms, value: ret[1].trim() ? evaluate(ret[1], scope) : null };
      throw NOPE;
    }
  } catch (e) {
    if (e !== NOPE) throw e;
    return fail('Simulator', 'This function uses JavaScript that the simulator does not model. It knows strings, templates, objects, event, process.env, console.log, setTimeout and the S3 Get and Put commands.');
  }
  return { log, ms, value: null };
}
