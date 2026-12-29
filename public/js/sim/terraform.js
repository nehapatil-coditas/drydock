// HCL parsing, plan and apply against a simulated AWS account, with real state semantics: drift, replace, import, moved.
import { absent, box } from './guard.js';
import { getopt } from './shell.js';
import { CmdError } from './vfs.js';
import { hash } from './util.js';

const fail = (m, code = 1) => { const e = new CmdError(m, code); e.raw = true; throw e; };
const tfErr = (title, detail = '') => fail(box('Error', title, detail));
const sim = (m) => fail(`simulator: ${m}`);
const PICK = 'This command requires that the address references one specific instance.\nTo view the available instances, use "terraform state list". Please modify \nthe address to reference a specific instance.';
const NO_STATE = 'No state file was found!\n\nState management commands require a state file. Run this command\nin a directory where Terraform has been run or use the -state flag\nto point the command to a specific state location.';
const UNKNOWN = '(known after apply)';
const eq = (a, b) => JSON.stringify(sort(a)) === JSON.stringify(sort(b));
const sort = (v) => (Array.isArray(v) ? v.map(sort) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sort(v[k])])) : v);

const TYPES = {
  aws_instance: { need: ['ami', 'instance_type'], force: ['ami', 'subnet_id', 'availability_zone', 'key_name'], opt: ['tags', 'vpc_security_group_ids', 'user_data', 'associate_public_ip_address', 'root_block_device'], id: 'i-', out: (id, h) => ({ arn: `arn:aws:ec2:eu-west-1:000000000000:instance/${id}`, public_ip: `203.0.113.${(parseInt(h.slice(0, 2), 16) % 200) + 10}`, private_ip: `10.0.1.${(parseInt(h.slice(2, 4), 16) % 200) + 10}` }) },
  aws_s3_bucket: { need: ['bucket'], force: ['bucket'], opt: ['tags', 'force_destroy'], id: (a) => a.bucket, out: (id) => ({ arn: `arn:aws:s3:::${id}` }) },
  aws_s3_bucket_versioning: { need: ['bucket', 'versioning_configuration'], force: ['bucket'], opt: [], id: (a) => a.bucket, out: () => ({}) },
  aws_security_group: { need: ['name'], force: ['name', 'vpc_id', 'description'], opt: ['ingress', 'egress', 'tags'], id: 'sg-', out: () => ({}) },
  aws_vpc: { need: ['cidr_block'], force: ['cidr_block'], opt: ['tags', 'enable_dns_hostnames'], id: 'vpc-', out: () => ({}) },
  aws_subnet: { need: ['vpc_id', 'cidr_block'], force: ['vpc_id', 'cidr_block', 'availability_zone'], opt: ['tags', 'map_public_ip_on_launch'], id: 'subnet-', out: () => ({}) },
  aws_db_instance: { need: ['identifier', 'engine', 'instance_class'], force: ['identifier', 'engine', 'availability_zone'], opt: ['allocated_storage', 'username', 'password', 'tags', 'skip_final_snapshot', 'backup_retention_period', 'storage_encrypted'], id: (a) => a.identifier, out: (id) => ({ endpoint: `${id}.db.eu-west-1.rds.example:5432` }) },
};

// ---- HCL --------------------------------------------------------------------------------------

export function parseHcl(src, file = 'main.tf') {
  let i = 0;
  const line = () => src.slice(0, i).split('\n').length;
  const die = (m) => tfErr(m, `  on ${file} line ${line()}`);
  const ws = (nl = true) => { for (;;) { if (/[ \t\r]/.test(src[i] ?? '') || (nl && src[i] === '\n')) i++; else if (src[i] === '#' || src.startsWith('//', i)) { while (i < src.length && src[i] !== '\n') i++; } else if (src.startsWith('/*', i)) { const e = src.indexOf('*/', i); i = e < 0 ? src.length : e + 2; } else return; } };
  const ident = () => { const m = /^[A-Za-z_][\w-]*/.exec(src.slice(i)); if (!m) return null; i += m[0].length; return m[0]; };
  const str = () => {
    i++;
    const parts = [];
    let t = '';
    while (src[i] !== '"') {
      if (i >= src.length || src[i] === '\n') die('Unterminated string');
      if (src.startsWith('${', i)) { i += 2; if (t) parts.push({ k: 'lit', v: t }); t = ''; parts.push(expr()); ws(); if (src[i] !== '}') die('Expected } to close the template'); i++; continue; }
      if (src[i] === '\\') { t += { n: '\n', t: '\t' }[src[i + 1]] ?? src[i + 1]; i += 2; continue; }
      t += src[i++];
    }
    i++;
    if (t || !parts.length) parts.push({ k: 'lit', v: t });
    return parts.length === 1 && parts[0].k === 'lit' ? parts[0] : { k: 'tmpl', parts };
  };
  const primary = () => {
    ws();
    const c = src[i];
    if (c === '"') return str();
    if (c === '[') { i++; const v = []; for (;;) { ws(); if (src[i] === ']') { i++; return { k: 'list', v }; } v.push(expr()); ws(); if (src[i] === ',') i++; else if (src[i] !== ']') die('Missing item separator. Expected a comma.'); } }
    if (c === '{') { i++; const v = []; for (;;) { ws(); if (src[i] === '}') { i++; return { k: 'map', v }; } const key = src[i] === '"' ? str().v : ident() ?? die('Invalid map key'); ws(); if (src[i] !== '=' && src[i] !== ':') die('Expected = after the map key'); i++; v.push([key, expr()]); ws(false); if (src[i] === ',') i++; } }
    const n = /^-?\d+(\.\d+)?/.exec(src.slice(i));
    if (n) { i += n[0].length; return { k: 'lit', v: Number(n[0]) }; }
    const id = ident();
    if (!id) die('Invalid expression');
    if (id === 'true' || id === 'false') return { k: 'lit', v: id === 'true' };
    if (id === 'null') return { k: 'lit', v: null };
    if (src[i] === '(') { i++; const a = []; for (;;) { ws(); if (src[i] === ')') { i++; break; } a.push(expr()); ws(); if (src[i] === ',') i++; } return { k: 'call', fn: id, a }; }
    const path = [id];
    for (;;) {
      if (src[i] === '.') { i++; const p = ident() ?? /^\d+|^\*/.exec(src.slice(i))?.[0] ?? die('Invalid attribute name'); if (/^[\d*]/.test(p)) i += p.length; path.push(p); }
      else if (src[i] === '[') { i++; const e = expr(); ws(); if (src[i] !== ']') die('Expected ]'); i++; path.push(e); }
      else return { k: 'ref', path };
    }
  };
  const expr = () => {
    const l = primary();
    ws(false);
    const op = /^(==|!=)/.exec(src.slice(i))?.[0];
    if (op) { i += 2; return cond({ k: 'cmp', op, l, r: primary() }); }
    return cond(l);
  };
  const cond = (c) => { ws(false); if (src[i] !== '?') return c; i++; const a = expr(); ws(); if (src[i] !== ':') die('Expected : in the conditional'); i++; return { k: 'cond', c, a, b: expr() }; };
  const body = (top) => {
    const b = { attrs: {}, blocks: [] };
    for (;;) {
      ws();
      if (i >= src.length) { if (!top) die('Unclosed configuration block'); return b; }
      if (src[i] === '}') { if (top) die('Unexpected }'); i++; return b; }
      const at = line();
      const name = ident() ?? die('Argument or block definition required');
      ws(false);
      if (src[i] === '=') { i++; if (name in b.attrs) die(`Attribute redefined: ${name}`); b.attrs[name] = expr(); ws(false); if (src[i] !== '\n' && src[i] !== '}' && i < src.length) die('Missing newline after argument'); continue; }
      const labels = [];
      while (src[i] === '"') { labels.push(str().v); ws(false); }
      if (src[i] !== '{') die('Invalid block definition. A block needs an opening {.');
      i++;
      b.blocks.push({ type: name, labels, line: at, file, body: body(false) });
    }
  };
  return body(true);
}

function load(w, dir, verb = 'plan') {
  const names = w.fs.list(dir).filter((n) => n.endsWith('.tf'));
  if (!names.length) tfErr('No configuration files', verb === 'apply' || verb === 'destroy' ? 'Apply requires configuration to be present. Applying without a configuration\nwould mark everything for destruction, which is normally not what is desired.\nIf you would like to destroy everything, run \'terraform destroy\' instead.' : 'Plan requires configuration to be present. Planning without a configuration\nwould mark everything for destruction, which is normally not what is\ndesired. If you would like to destroy everything, run plan with the\n-destroy option. Otherwise, create a Terraform configuration file (.tf\nfile) and try again.');
  const cfg = { res: [], vars: {}, locals: {}, outputs: {}, moved: [], providers: [] };
  for (const n of names) {
    const b = parseHcl(w.fs.read(`${dir}/${n}`), n);
    for (const x of b.blocks) {
      if (x.type === 'resource') {
        const [type, name] = x.labels;
        if (!name) tfErr('Missing name for resource', `  on ${n} line ${x.line}: a resource needs a type and a name.`);
        if (cfg.res.some((r) => r.type === type && r.name === name)) tfErr(`Duplicate resource "${type}" configuration`, `  on ${n} line ${x.line}: "${name}" was already declared.`);
        cfg.res.push({ ...x, type, name });
      } else if (x.type === 'variable') cfg.vars[x.labels[0]] = x.body.attrs;
      else if (x.type === 'locals') Object.assign(cfg.locals, x.body.attrs);
      else if (x.type === 'output') cfg.outputs[x.labels[0]] = x.body.attrs;
      else if (x.type === 'moved') cfg.moved.push([refStr(x.body.attrs.from), refStr(x.body.attrs.to)]);
      else if (x.type === 'provider') cfg.providers.push(x.labels[0]);
      else if (x.type !== 'terraform' && x.type !== 'data') tfErr(`Unsupported block type "${x.type}"`, `  on ${n} line ${x.line}`);
    }
  }
  return cfg;
}

const refStr = (r) => (r?.path ?? []).map((p, i) => (typeof p === 'string' ? (i ? '.' : '') + p : `[${typeof p.v === 'string' ? `"${p.v}"` : p.v}]`)).join('');

// ---- evaluation -------------------------------------------------------------------------------

function evaluate(e, s) {
  switch (e.k) {
    case 'lit': return e.v;
    case 'list': return e.v.map((x) => evaluate(x, s));
    case 'map': return Object.fromEntries(e.v.map(([k, v]) => [k, evaluate(v, s)]));
    case 'tmpl': { const p = e.parts.map((x) => evaluate(x, s)); return p.includes(UNKNOWN) ? UNKNOWN : p.join(''); }
    case 'cmp': { const same = eq(evaluate(e.l, s), evaluate(e.r, s)); return e.op === '==' ? same : !same; }
    case 'cond': return evaluate(evaluate(e.c, s) ? e.a : e.b, s);
    case 'call': {
      const a = e.a.map((x) => evaluate(x, s));
      const fns = { toset: () => [...new Set(a[0])].sort(), length: () => (Array.isArray(a[0]) ? a[0].length : Object.keys(a[0]).length), upper: () => String(a[0]).toUpperCase(), lower: () => String(a[0]).toLowerCase(), merge: () => Object.assign({}, ...a), join: () => a[1].join(a[0]), tostring: () => String(a[0]), format: () => { let i = 1; return a[0].replace(/%[sd]/g, () => a[i++]); } };
      return Object.hasOwn(fns, e.fn) ? fns[e.fn]() : sim(`the function ${e.fn}() is not simulated. Simulated here: ${Object.keys(fns).join(', ')}.`);
    }
    case 'ref': return resolve(e.path, s);
    default: return null;
  }
}

function resolve(path, s) {
  const [root, a, ...rest] = path;
  const dig = (v, ks) => ks.reduce((x, k) => (x === UNKNOWN ? UNKNOWN : k === '*' ? x : Array.isArray(x) && typeof k === 'string' && !/^\d+$/.test(k) ? x.map((y) => y[k]) : x?.[typeof k === 'string' ? k : evaluate(k, s)]), v);
  if (root === 'var') { if (!(a in s.cfg.vars)) tfErr('Reference to undeclared input variable', `An input variable with the name "${a}" has not been declared.`); return dig(s.vars[a], rest); }
  if (root === 'local') { if (!(a in s.cfg.locals)) tfErr('Reference to undeclared local value', `A local value with the name "${a}" has not been declared.`); return dig(evaluate(s.cfg.locals[a], s), rest); }
  if (root === 'count') return s.count;
  if (root === 'each') return a === 'key' ? s.each?.key : dig(s.each?.value, rest);
  if (root === 'path' || root === 'terraform') return a === 'workspace' ? 'default' : '.';
  const r = s.cfg.res.find((x) => x.type === root && x.name === a);
  if (!r) tfErr('Reference to undeclared resource', `A managed resource "${root}" "${a}" has not been declared in the root module.`);
  const base = `${root}.${a}`;
  const val = (addr, attrs) => { const st = s.state.find((x) => x.addr === addr && !s.stale?.has(addr)); if (!st) return attrs.length ? UNKNOWN : {}; const full = { ...st.attrs, ...st.computed, id: st.id }; if (attrs.length && !(attrs[0] in full)) { if (!known(root, attrs[0])) tfErr('Unsupported attribute', `This object has no argument, nested block, or exported attribute named "${attrs[0]}".`); return null; } return dig(full, attrs); };
  if (r.body.attrs.count || r.body.attrs.for_each) {
    if (rest[0] === '*') return s.state.filter((x) => x.addr.startsWith(base + '[')).map((x) => ({ ...x.attrs, ...x.computed, id: x.id })[rest[1]]);
    if (rest[0] == null || typeof rest[0] === 'string') tfErr('Missing resource instance key', `Because ${base} has "count" or "for_each" set, its attributes must be accessed on specific instances.`);
    const k = evaluate(rest[0], s);
    return val(`${base}[${typeof k === 'string' ? `"${k}"` : k}]`, rest.slice(1));
  }
  return val(base, rest);
}
const known = (t, a) => a === 'id' || [...(TYPES[t]?.need ?? []), ...(TYPES[t]?.opt ?? []), ...(TYPES[t]?.force ?? []), ...Object.keys(TYPES[t]?.out('x', '00000000') ?? {})].includes(a);

const META = ['count', 'for_each', 'depends_on', 'provider'];
function bodyVal(b, s) {
  const o = {};
  for (const [k, e] of Object.entries(b.attrs)) if (!META.includes(k)) { const v = evaluate(e, s); if (v !== null) o[k] = v; }
  for (const x of b.blocks) if (x.type !== 'lifecycle') (o[x.type] ??= []).push(bodyVal(x.body, s));
  return o;
}

function instances(r, s) {
  const a = r.body.attrs;
  const base = `${r.type}.${r.name}`;
  if (a.count) { const n = evaluate(a.count, s); return Array.from({ length: n }, (_, i) => ({ addr: `${base}[${i}]`, s: { ...s, count: i } })); }
  if (a.for_each) { const v = evaluate(a.for_each, s); return (Array.isArray(v) ? v.map((x) => [x, x]) : Object.entries(v)).map(([k, x]) => ({ addr: `${base}["${k}"]`, s: { ...s, each: { key: k, value: x } } })); }
  return [{ addr: base, s }];
}

function refsIn(e, out = []) {
  if (Array.isArray(e)) e.forEach((x) => refsIn(x, out));
  else if (e && typeof e === 'object') { if (e.k === 'ref' && /^aws_/.test(e.path[0])) out.push(`${e.path[0]}.${e.path[1]}`); Object.values(e).forEach((x) => refsIn(x, out)); }
  return out;
}

function ordered(cfg) {
  const out = [];
  const visit = (r, trail) => {
    if (out.includes(r)) return;
    if (trail.includes(r)) tfErr('Cycle', trail.map((x) => `${x.type}.${x.name}`).join(', '));
    for (const d of refsIn(r.body)) { const t = cfg.res.find((x) => `${x.type}.${x.name}` === d); if (t && t !== r) visit(t, [...trail, r]); }
    out.push(r);
  };
  cfg.res.forEach((r) => visit(r, []));
  return out;
}

function check(r, attrs) {
  const t = TYPES[r.type] ?? sim(`the resource type ${r.type} is not simulated. Simulated here: ${Object.keys(TYPES).join(', ')}.`);
  for (const n of t.need) if (!(n in attrs)) tfErr('Missing required argument', `  on ${r.file} line ${r.line}, in resource "${r.type}" "${r.name}":\nThe argument "${n}" is required, but no definition was found.`);
  for (const n of Object.keys(attrs)) if (![...t.need, ...t.force, ...t.opt].includes(n)) tfErr('Unsupported argument', `  on ${r.file} line ${r.line}, in resource "${r.type}" "${r.name}":\nAn argument named "${n}" is not expected here.`);
}

// ---- plan and apply ---------------------------------------------------------------------------

function scope(w, dir, cfg, f, all) {
  const vars = {};
  const fromFile = w.fs.exists(`${dir}/terraform.tfvars`) ? parseHcl(w.fs.read(`${dir}/terraform.tfvars`), 'terraform.tfvars').attrs : {};
  const cli = Object.fromEntries((all?.var ?? []).map((v) => [v.slice(0, v.indexOf('=')), v.slice(v.indexOf('=') + 1)]));
  for (const [n, a] of Object.entries(cfg.vars)) {
    if (n in cli) vars[n] = cli[n];
    else if (n in fromFile) vars[n] = evaluate(fromFile[n], { cfg, vars: {}, state: [] });
    else if (`TF_VAR_${n}` in w.env) vars[n] = w.env[`TF_VAR_${n}`];
    else if (a.default) vars[n] = evaluate(a.default, { cfg, vars: {}, state: [] });
    else tfErr('No value for required variable', `The root module input variable "${n}" is not set, and has no default value. Use a -var or -var-file\ncommand line argument to provide a value for this variable.`);
  }
  return vars;
}

export function plan(w, dir, { f = {}, all = {}, destroy = false } = {}) {
  const T = w.tf[dir];
  const cfg = load(w, dir);
  const vars = scope(w, dir, cfg, f, all);
  const state = structuredClone(T.state);
  const drift = [];
  for (const [from, to] of cfg.moved) for (const x of state) if (x.addr === from && !state.some((y) => y.addr === to)) { x.addr = to; x.moved = from; }
  for (const x of [...state]) {
    const real = w.cloud[x.id]?.state === 'terminated' ? undefined : w.cloud[x.id];
    if (!real) { drift.push(`${x.addr} has been deleted outside of Terraform`); state.splice(state.indexOf(x), 1); continue; }
    if (!eq(x.attrs, real.attrs)) { drift.push(`${x.addr} has changed outside of Terraform`); x.attrs = structuredClone(real.attrs); }
  }
  const actions = [];
  const wanted = new Set();
  const stale = new Set();
  const s = { cfg, vars, state, stale };
  if (!destroy) for (const r of ordered(cfg)) for (const inst of instances(r, s)) {
    const attrs = bodyVal(r.body, inst.s);
    check(r, attrs);
    wanted.add(inst.addr);
    const cur = state.find((x) => x.addr === inst.addr);
    const targeted = !all.target || all.target.some((t) => inst.addr === t || inst.addr.startsWith(t + '['));
    if (!cur) { if (targeted) actions.push({ act: 'create', addr: inst.addr, r, s: inst.s, after: attrs }); continue; }
    const diff = {};
    for (const k of new Set([...Object.keys(attrs), ...(cur.keys ?? [])])) if (!eq(attrs[k], cur.attrs[k])) diff[k] = [cur.attrs[k], attrs[k]];
    if (Object.keys(diff).length && targeted) {
      const force = Object.keys(diff).filter((k) => TYPES[r.type].force.includes(k));
      actions.push({ act: force.length ? 'replace' : 'update', addr: inst.addr, r, s: inst.s, after: attrs, diff, force, cur });
      if (force.length) stale.add(inst.addr);
    } else if (cur.moved) actions.push({ act: 'move', addr: inst.addr, from: cur.moved });
  }
  for (const x of state) if (!wanted.has(x.addr)) actions.push({ act: 'delete', addr: x.addr, cur: x });
  for (const a of actions) if (a.act === 'delete' || a.act === 'replace') {
    const r = cfg.res.find((x) => a.addr === `${x.type}.${x.name}` || a.addr.startsWith(`${x.type}.${x.name}[`));
    const lc = r?.body.blocks.find((b) => b.type === 'lifecycle');
    if (lc?.body.attrs.prevent_destroy?.v === true) tfErr('Instance cannot be destroyed', `Resource ${a.addr} has lifecycle.prevent_destroy set, but the plan calls for this resource to be destroyed.`);
  }
  return { cfg, vars, state, actions, drift };
}

const val = (v) => (v === undefined || v === null ? 'null' : v === UNKNOWN ? v : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'string' ? `"${v}"` : String(v));
const count = (p) => { const n = (a) => p.actions.filter((x) => a.includes(x.act)).length; return { add: n(['create', 'replace']), change: n(['update']), destroy: n(['delete', 'replace']) }; };

function render(p) {
  let out = '';
  if (p.drift.length) out += `Note: Objects have changed outside of Terraform\n\n${p.drift.map((d) => `  # ${d}`).join('\n')}\n\n`;
  if (!p.actions.length) return `${out}No changes. Your infrastructure matches the configuration.\n`;
  const word = { create: 'will be created', update: 'will be updated in-place', replace: 'must be replaced', delete: 'will be destroyed', move: 'has moved' };
  const sym = { create: '  +', update: '  ~', replace: '-/+', delete: '  -', move: '   ' };
  out += 'Terraform will perform the following actions:\n';
  for (const a of p.actions) {
    out += `\n  # ${a.act === 'move' ? `${a.from} ${word.move} to ${a.addr}` : `${a.addr} ${word[a.act]}`}\n`;
    if (a.act === 'move') continue;
    const [t, n] = a.addr.split('.');
    out += `${sym[a.act]} resource "${t}" "${n.replace(/\[.*/, '')}" {\n`;
    if (a.act === 'create') out += Object.entries(a.after).map(([k, v]) => `      + ${k} = ${val(v)}\n`).join('') + '      + id = (known after apply)\n';
    if (a.diff) out += Object.entries(a.diff).map(([k, [x, y]]) => `      ~ ${k} = ${val(x)} -> ${val(y)}${a.force?.includes(k) ? ' # forces replacement' : ''}\n`).join('');
    if (a.act === 'delete') out += `      - id = "${a.cur.id}" -> null\n`;
    out += '    }\n';
  }
  const c = count(p);
  return `${out}\nPlan: ${c.add} to add, ${c.change} to change, ${c.destroy} to destroy.\n`;
}

function save(w, dir) {
  const T = w.tf[dir];
  T.serial = (T.serial ?? 0) + 1;
  w.fs.nodes[`${dir}/terraform.tfstate`] = { t: 'f', m: 0o644, o: 'dev', c: JSON.stringify({ version: 4, serial: T.serial, outputs: T.outputs ?? {}, resources: T.state.map((x) => ({ address: x.addr, type: x.type, id: x.id, attributes: x.attrs })) }, null, 2) + '\n' };
}

function make(w, type, attrs) {
  const t = TYPES[type];
  const h = hash(type + JSON.stringify(attrs) + w.id('cloud'));
  const id = typeof t.id === 'string' ? t.id + h.slice(0, 12) : t.id(attrs);
  const cid = type === 'aws_s3_bucket_versioning' ? `${id}/versioning` : id;
  if (w.cloud[cid]) tfErr(`creating ${type} (${id}): already exists`, `  with ${a.addr}`);
  w.cloud[cid] = { type, attrs: structuredClone(attrs) };
  return { id: cid, computed: t.out(id, h) };
}

function apply(w, dir, p) {
  const T = w.tf[dir];
  T.state = p.state.map((x) => { delete x.moved; return x; });
  const live = (s) => ({ ...s, state: T.state, stale: new Set() });
  let out = '';
  try {
    for (const a of p.actions.filter((x) => x.act === 'delete' || x.act === 'replace').reverse()) { delete w.cloud[a.cur.id]; T.state = T.state.filter((x) => x.addr !== a.addr); out += `${a.addr}: Destruction complete\n`; }
    for (const a of p.actions) {
      if (a.act === 'create' || a.act === 'replace') { const attrs = bodyVal(a.r.body, live(a.s)); const m = make(w, a.r.type, attrs); T.state.push({ addr: a.addr, type: a.r.type, attrs, keys: Object.keys(attrs), ...m }); out += `${a.addr}: Creation complete [id=${m.id}]\n`; }
      if (a.act === 'update') { const x = T.state.find((y) => y.addr === a.addr); const attrs = bodyVal(a.r.body, live(a.s)); x.attrs = { ...x.attrs, ...attrs }; for (const k of x.keys ?? []) if (!(k in attrs)) delete x.attrs[k]; x.keys = Object.keys(attrs); w.cloud[x.id].attrs = structuredClone(x.attrs); out += `${a.addr}: Modifications complete [id=${x.id}]\n`; }
    }
    T.outputs = Object.fromEntries(Object.entries(p.cfg.outputs).map(([k, a]) => [k, evaluate(a.value, live({ cfg: p.cfg, vars: p.vars }))]));
  } catch (e) { e.out = out; throw e; } finally { save(w, dir); }
  const c = count(p);
  const o = Object.entries(T.outputs);
  return `${out}\nApply complete! Resources: ${c.add} added, ${c.change} changed, ${c.destroy} destroyed.\n${o.length ? `\nOutputs:\n\n${o.map(([k, v]) => `${k} = ${val(v)}`).join('\n')}\n` : ''}`;
}

export function fmtHcl(src) {
  let d = 0;
  const rows = src.replace(/\r/g, '').split('\n').map((raw) => {
    const l = raw.trim();
    const bare = l.replace(/"(?:\\.|[^"\\])*"/g, '""').replace(/#.*$/, '');
    const open = (bare.match(/[{[(]/g) ?? []).length;
    const close = (bare.match(/[}\])]/g) ?? []).length;
    const lead = (/^[}\])]+/.exec(bare)?.[0] ?? '').length;
    const pad = Math.max(0, d - lead);
    d = Math.max(0, d + open - close);
    return { t: l, pad, m: open === close || open > close ? /^([\w-]+|"[^"]+")\s*=\s*(.*)$/.exec(l) : null, multi: open > close };
  });
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].m) continue;
    let j = i;
    while (j < rows.length && rows[j].m && rows[j].pad === rows[i].pad && !(j > i && rows[j - 1].multi)) j++;
    const w = Math.max(...rows.slice(i, j).map((r) => (r.multi && j - i > 1 ? 0 : r.m[1].length)));
    for (let k = i; k < j; k++) rows[k].t = `${rows[k].m[1].padEnd(rows[k].multi ? 0 : w)} = ${rows[k].m[2]}`;
    i = j - 1;
  }
  return rows.map((r) => (r.t ? '  '.repeat(r.pad) + r.t : '')).join('\n');
}

export const terraform = {
  tf: (c) => terraform.terraform(c), tofu: (c) => terraform.terraform(c),
  terraform({ w, args }) {
    const dir = w.cwd;
    const { f, all, _ } = getopt(args.map((a) => (/^-[a-z]{2,}/.test(a) ? '-' + a : a)), 'var target');
    const [verb, ...r] = _;
    const T = (w.tf[dir] ??= { init: false, state: [] });
    const ready = () => { if (!T.init) { load(w, dir, verb); if (verb === 'validate') tfErr('Missing required provider', "This configuration requires provider registry.terraform.io/hashicorp/aws,\nbut that provider isn't available. You may be able to install it\nautomatically by running:\n  terraform init"); tfErr('Inconsistent dependency lock file', 'The following dependency selections recorded in the lock file are\ninconsistent with the current configuration:\n  - provider registry.terraform.io/hashicorp/aws: required by this configuration but no version is selected\n\nTo make the initial dependency selections that will initialize the\ndependency lock file, run:\n  terraform init'); }; };
    const unlocked = () => { if (T.lock) tfErr('Error acquiring the state lock', `Error message: resource temporarily unavailable\nLock Info:\n  ID:        ${T.lock.id}\n  Operation: ${T.lock.op}\n  Who:       ${T.lock.who}\n  Created:   ${T.lock.created}\n\nTerraform acquires a state lock to protect the state from being written\nby multiple users at the same time. Please resolve the issue above and try\nagain. For most commands, you can disable locking with the "-lock=false"\nflag, but this is not recommended.`); };
    switch (verb) {
      case 'init': if (!w.fs.list(dir).some((n) => n.endsWith('.tf'))) return 'Terraform initialized in an empty directory!\n\nThe directory has no Terraform configuration files. You may begin working\nwith Terraform immediately by creating Terraform configuration files.'; load(w, dir); T.init = true; w.fs.write(`${dir}/.terraform.lock.hcl`, 'provider "registry.terraform.io/hashicorp/aws" {\n  version = "5.80.0"\n}\n'); return 'Initializing the backend...\nInitializing provider plugins...\n- Installed hashicorp/aws v5.80.0\n\nTerraform has been successfully initialized!';
      case 'fmt': { const ch = []; for (const n of w.fs.list(dir).filter((x) => /\.tf(vars)?$/.test(x))) { const a = w.fs.read(`${dir}/${n}`); const b = fmtHcl(a); if (a !== b) { ch.push(n); if (!f.check) w.fs.write(`${dir}/${n}`, b); } } return { out: ch.join('\n'), code: f.check && ch.length ? 3 : 0 }; }
      case 'validate': { ready(); const cfg = load(w, dir); const s = { cfg, vars: Object.fromEntries(Object.entries(cfg.vars).map(([k, a]) => [k, a.default ? evaluate(a.default, { cfg, vars: {}, state: [] }) : UNKNOWN])), state: [] }; for (const r2 of ordered(cfg)) for (const i of instances(r2, s)) check(r2, bodyVal(r2.body, i.s)); for (const o of Object.values(cfg.outputs)) evaluate(o.value, s); return 'Success! The configuration is valid.'; }
      case 'plan': { ready(); unlocked(); const p = plan(w, dir, { f, all, destroy: f.destroy }); return { out: render(p), code: f['detailed-exitcode'] && p.actions.length ? 2 : 0 }; }
      case 'apply': case 'destroy': {
        ready(); unlocked();
        if (f['refresh-only']) { const p = plan(w, dir, { f, all }); T.state = p.state; save(w, dir); return p.drift.length ? `${p.drift.join('\n')}\n\nApply complete! State updated to match the real infrastructure.` : 'No changes.'; }
        const p = plan(w, dir, { f, all, destroy: verb === 'destroy' || f.destroy });
        if (!p.actions.length) { T.state = p.state; return render(p); }
        if (!f['auto-approve']) { w.pending = ['terraform', ...args, '-auto-approve']; return `${render(p)}\nDo you want to perform these actions?\n  Only 'yes' will be accepted to approve. Type it at the next prompt.`; }
        return render(p) + '\n' + apply(w, dir, p);
      }
      case 'output': { const o = T.outputs ?? {}; if (!Object.keys(o).length && !f.json) return box('Warning', 'No outputs found', 'The state file either has no outputs defined, or all the defined outputs\nare empty. Please define an output in your configuration with the `output`\nkeyword and run `terraform refresh` for it to become available. If you are\nusing interpolation, please verify the interpolated value is not empty. You\ncan use the `terraform console` command to assist.'); if (r[0]) return r[0] in o ? (f.raw ? { out: String(o[r[0]]) } : val(o[r[0]])) : tfErr(`Output "${r[0]}" not found`, 'The output variable requested could not be found in the state\nfile. If you recently added this to your configuration, be\nsure to run `terraform apply`, since the state won\'t be updated\nwith new output variables until that command is run.'); return f.json ? JSON.stringify(o, null, 2) : Object.entries(o).map(([k, v]) => `${k} = ${val(v)}`).join('\n'); }
      case 'show': return T.state.map((x) => showRes(x)).join('\n') || 'No state.';
      case 'refresh': return terraform.terraform({ w, args: ['apply', '-refresh-only', '-auto-approve'] });
      case 'state': {
        const [sv, a, b] = r;
        if (!T.state.length && sv !== 'show' && !w.fs.exists(`${dir}/terraform.tfstate`)) fail(NO_STATE);
        if (sv === 'list') return T.state.map((x) => x.addr).sort().join('\n');
        const x = T.state.find((y) => y.addr === a) ?? (sv === 'show' ? fail(`${/^[\w-]+\./.test(a) ? 'No instance found for the given address!' : `Error parsing instance address: ${a}`}\n\n${PICK}`) : tfErr('Invalid target address', 'No matching objects found. To view the available instances, use "terraform\nstate list". Please modify the address to reference a specific instance.'));
        if (sv === 'show') return showRes(x);
        unlocked();
        if (sv === 'rm') { T.state = T.state.filter((y) => y !== x); save(w, dir); return `Removed ${a}\nSuccessfully removed 1 resource instance(s).`; }
        if (sv === 'mv') { if (T.state.some((y) => y.addr === b)) tfErr('Invalid target address', `Cannot move to ${b}: there is already a resource instance at that address.`); x.addr = b; save(w, dir); return `Move "${a}" to "${b}"\nSuccessfully moved 1 object(s).`; }
        return fail(absent(`terraform state ${sv}`));
      }
      case 'import': {
        ready(); unlocked();
        const [addr, id] = r;
        const cfg = load(w, dir);
        const type = addr?.split('.')[0];
        if (!cfg.res.some((x) => addr === `${x.type}.${x.name}` || addr?.startsWith(`${x.type}.${x.name}[`))) tfErr(`resource address "${addr}" does not exist in the configuration.`, `Before importing this resource, please create its configuration in the root module, for example:\n\nresource "${type}" "${addr?.split('.')[1] ?? 'name'}" {\n  # (resource arguments)\n}`);
        const real = w.cloud[id];
        if (!real || real.type !== type) tfErr('Cannot import non-existent remote object', `While attempting to import an existing object to "${addr}", the provider detected that no object exists with the id "${id}".`);
        if (T.state.some((x) => x.addr === addr)) tfErr('Resource already managed by Terraform', `Terraform is already managing a remote object for ${addr}. To import to this\naddress you must first remove the existing object from the state.`);
        T.state.push({ addr, type, id, attrs: structuredClone(real.attrs), keys: Object.keys(real.attrs), computed: TYPES[type].out(id, hash(id)) });
        save(w, dir);
        return `${addr}: Import prepared!\n\nImport successful!\n\nThe resources that were imported are shown above. These resources are now in\nyour Terraform state and will henceforth be managed by Terraform.`;
      }
      case 'force-unlock': { if (!T.lock) tfErr('Failed to unlock state', 'The state is not locked.'); if (r[0] !== T.lock.id) tfErr('Failed to unlock state', `lock ID "${r[0]}" does not match existing lock ID "${T.lock.id}"`); delete T.lock; return 'Terraform state has been successfully unlocked!'; }
      case 'version': return 'Terraform v1.14.4 (simulated)';
      case 'workspace': return '* default';
      default: return fail(absent(`terraform ${verb}`));
    }
  },
};
const showRes = (x) => `# ${x.addr}:\nresource "${x.type}" "${x.addr.split('.')[1].replace(/\[.*/, '')}" {\n${Object.entries({ ...x.attrs, ...x.computed, id: x.id }).map(([k, v]) => `    ${k} = ${k === 'password' ? '(sensitive value)' : val(v)}`).join('\n')}\n}`;
