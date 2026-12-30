// A PromQL subset over simulated series: selectors, rate, aggregation, arithmetic, comparison and histogram_quantile.
import * as yaml from '../../vendor/js-yaml.mjs';
import { getopt } from './shell.js';
import { CmdError } from './vfs.js';
import { table } from './util.js';

const fail = (m, code = 1) => { const e = new CmdError(m, code); e.raw = true; throw e; };
const bad = (m) => fail(`query failed: bad_data: parse error: ${m}`);
const AGG = { sum: (v) => v.reduce((a, b) => a + b, 0), avg: (v) => v.reduce((a, b) => a + b, 0) / v.length, max: (v) => Math.max(...v), min: (v) => Math.min(...v), count: (v) => v.length };
const RANGE = ['rate', 'irate', 'increase', 'avg_over_time', 'max_over_time'];

export function parseQL(text) {
  const src = text.trim();
  const re = /\s*(?:("(?:[^"\\]|\\.)*"|'[^']*')|(\[\d+[smhd]\])|(\d+(?:\.\d+)?(?:e-?\d+)?)|([A-Za-z_:][\w:]*)|(=~|!~|!=|==|>=|<=|[-+*/(){},=<>]))/y;
  const t = [];
  let pos = 0;
  while (src.slice(pos).trim()) { re.lastIndex = pos; const m = re.exec(src); if (!m) bad(`unexpected character at ${pos + 1}: "${src.slice(pos).trim()[0]}"`); pos = re.lastIndex; t.push(m[1] ? { s: m[1].slice(1, -1) } : m[2] ? { r: m[2] } : m[3] ? { n: Number(m[3]) } : m[4] ? { id: m[4] } : { op: m[5] }); }
  let i = 0;
  const is = (o) => t[i]?.op === o;
  const eat = (o) => { if (!is(o)) bad(`expected "${o}"${t[i] ? '' : ' but reached the end of the query'}`); i++; };
  const labels = () => { eat('('); const l = []; while (!is(')')) { l.push(t[i++]?.id ?? bad('expected a label name')); if (is(',')) i++; } eat(')'); return l; };
  const atom = () => {
    const x = t[i++];
    if (!x) bad('unexpected end of query');
    if (x.n != null) return { k: 'num', v: x.n };
    if (x.op === '(') { const e = cmp(); eat(')'); return e; }
    if (x.op === '-') return { k: 'bin', op: '-', l: { k: 'num', v: 0 }, r: atom() };
    if (!x.id) bad(`unexpected ${x.op ?? x.s ?? x.r}`);
    if (x.id in AGG && (is('(') || t[i]?.id === 'by' || t[i]?.id === 'without')) {
      let by = null;
      let without = false;
      const grp = () => { if (t[i]?.id === 'by' || t[i]?.id === 'without') { without = t[i++].id === 'without'; by = labels(); } };
      grp(); eat('('); const e = cmp(); eat(')'); grp();
      return { k: 'agg', fn: x.id, by, without, e };
    }
    if (x.id === 'histogram_quantile') { eat('('); const q = cmp(); eat(','); const e = cmp(); eat(')'); return { k: 'hq', q, e }; }
    if (RANGE.includes(x.id)) { eat('('); const e = atom(); if (!e.range) bad(`expected type range vector in call to function "${x.id}", got instant vector. Add a range such as [5m].`); eat(')'); return { k: 'fn', fn: x.id, e }; }
    if (is('(')) bad(`unknown function with name "${x.id}"`);
    const m = [];
    if (is('{')) { i++; while (!is('}')) { const l = t[i++]?.id ?? bad('expected a label name'); const op = t[i++]?.op; if (!['=', '!=', '=~', '!~'].includes(op)) bad('expected a label matching operator'); const v = t[i++]; if (v?.s == null) bad('label values must be quoted'); m.push([l, op, v.s]); if (is(',')) i++; } eat('}'); }
    const sel = { k: 'sel', name: x.id, m };
    if (t[i]?.r) sel.range = t[i++].r;
    return sel;
  };
  const bin = (ops, next) => () => { let l = next(); while (t[i]?.op && ops.includes(t[i].op)) { const op = t[i++].op; l = { k: 'bin', op, l, r: next() }; } return l; };
  const mul = bin(['*', '/'], atom);
  const add = bin(['+', '-'], mul);
  const cmp = bin(['>', '<', '>=', '<=', '==', '!='], add);
  const e = cmp();
  if (i < t.length) bad(`unexpected "${t[i].id ?? t[i].op ?? t[i].n ?? t[i].s}"`);
  return e;
}

const keyOf = (l) => JSON.stringify(Object.entries(l).sort(([a], [b]) => (a < b ? -1 : 1)));
const OPS = { '+': (a, b) => a + b, '-': (a, b) => a - b, '*': (a, b) => a * b, '/': (a, b) => a / b, '>': (a, b) => a > b, '<': (a, b) => a < b, '>=': (a, b) => a >= b, '<=': (a, b) => a <= b, '==': (a, b) => a === b, '!=': (a, b) => a !== b };

// Returns a number or [{ name, labels, v }]
export function evalQL(e, metrics) {
  const go = (x) => evalQL(x, metrics);
  if (e.k === 'num') return e.v;
  if (e.k === 'sel') {
    if (e.range) bad('range vectors cannot be shown directly. Wrap it in rate().');
    return select(e, metrics).map((s) => ({ name: s.name, labels: s.labels, v: s.v }));
  }
  if (e.k === 'fn') return select(e.e, metrics).map((s) => ({ labels: s.labels, v: e.fn === 'increase' ? (s.r ?? 0) * secs(e.e.range) : e.fn.endsWith('over_time') ? s.v : s.r ?? 0 }));
  if (e.k === 'agg') {
    const v = go(e.e);
    if (!Array.isArray(v)) bad('expected type instant vector in aggregation expression, got scalar');
    const g = new Map();
    for (const s of v) { const l = Object.fromEntries(Object.entries(s.labels).filter(([k]) => (e.by ? e.by.includes(k) !== e.without : false))); const k = keyOf(l); if (!g.has(k)) g.set(k, { labels: l, vs: [] }); g.get(k).vs.push(s.v); }
    return [...g.values()].map((x) => ({ labels: x.labels, v: AGG[e.fn](x.vs) }));
  }
  if (e.k === 'hq') {
    const q = go(e.q);
    const g = new Map();
    for (const s of go(e.e)) { const { le, ...l } = s.labels; if (le == null) continue; const k = keyOf(l); if (!g.has(k)) g.set(k, { labels: l, b: [] }); g.get(k).b.push([le === '+Inf' ? Infinity : Number(le), s.v]); }
    return [...g.values()].map(({ labels, b }) => {
      b.sort((x, y) => x[0] - y[0]);
      const total = b[b.length - 1][1];
      const rank = q * total;
      const i = b.findIndex((x) => x[1] >= rank);
      if (!total) return { labels, v: NaN };
      if (b[i][0] === Infinity) return { labels, v: b[i - 1]?.[0] ?? NaN };
      const [lo, cl] = i ? b[i - 1] : [0, 0];
      return { labels, v: b[i][1] === cl ? b[i][0] : lo + (b[i][0] - lo) * ((rank - cl) / (b[i][1] - cl)) };
    });
  }
  const l = go(e.l);
  const r = go(e.r);
  const f = OPS[e.op];
  const isCmp = /[<>=]/.test(e.op);
  if (!Array.isArray(l) && !Array.isArray(r)) return Number(f(l, r));
  if (!Array.isArray(r)) return l.flatMap((s) => (isCmp ? (f(s.v, r) ? [s] : []) : [{ labels: s.labels, v: f(s.v, r) }]));
  if (!Array.isArray(l)) return r.flatMap((s) => (isCmp ? (f(l, s.v) ? [s] : []) : [{ labels: s.labels, v: f(l, s.v) }]));
  const idx = new Map(r.map((s) => [keyOf(s.labels), s]));
  return l.flatMap((s) => { const o = idx.get(keyOf(s.labels)); if (!o) return []; return isCmp ? (f(s.v, o.v) ? [s] : []) : [{ labels: s.labels, v: f(s.v, o.v) }]; });
}
const secs = (r) => Number(r.slice(1, -2)) * { s: 1, m: 60, h: 3600, d: 86400 }[r[r.length - 2]];

function select(e, metrics) {
  const re = (v) => { try { return new RegExp(`^(?:${v})$`); } catch { return bad(`invalid regex ${v}`); } };
  return metrics.filter((s) => s.name === e.name && e.m.every(([l, op, v]) => { const x = s.labels[l] ?? ''; return op === '=' ? x === v : op === '!=' ? x !== v : op === '=~' ? re(v).test(x) : !re(v).test(x); }));
}

export function query(w, q) { return evalQL(parseQL(q), w.metrics); }
const show = (s) => `${s.name ?? ''}{${Object.entries(s.labels).map(([k, v]) => `${k}="${v}"`).join(', ')}} => ${Number.isNaN(s.v) ? 'NaN' : Number(s.v.toPrecision(5))}`;

export function checkRules(text) {
  let doc;
  try { doc = yaml.load(text); } catch (e) { return { err: `yaml: ${e.reason ?? e.message}${e.mark ? ` (line ${e.mark.line + 1})` : ''}` }; }
  if (!Array.isArray(doc?.groups)) return { err: 'groups: must be a list of rule groups' };
  const rules = [];
  for (const g of doc.groups) {
    if (!g?.name) return { err: 'Groupname must not be empty' };
    for (const r of g.rules ?? []) {
      if (!r?.alert && !r?.record) return { err: `group "${g.name}": one of 'record' or 'alert' must be set` };
      if (!r.expr) return { err: `group "${g.name}", "${r.alert ?? r.record}": field 'expr' must be set` };
      try { parseQL(String(r.expr)); } catch (e) { return { err: `"${r.alert ?? r.record}": could not parse expression: ${e.message}` }; }
      if (r.for && !/^\d+(ms|s|m|h|d)$/.test(r.for)) return { err: `"${r.alert}": not a valid duration string: "${r.for}"` };
      rules.push({ group: g.name, name: r.alert ?? r.record, expr: String(r.expr), for: r.for, labels: r.labels ?? {}, annotations: r.annotations ?? {} });
    }
  }
  return { rules };
}

export function firing(w) {
  return w.alerts.rules.flatMap((r) => { let v; try { v = query(w, r.expr); } catch { return []; } return (Array.isArray(v) ? v : []).map((s) => ({ name: r.name, labels: { ...s.labels, ...r.labels }, summary: r.annotations.summary ?? '', v: s.v })); });
}

// The HTTP API, which answers with JSON. Dashboards ask Prometheus in the same way.
const number = (v) => (Number.isNaN(v) ? 'NaN' : v === Infinity ? '+Inf' : String(v));
export function promHttp(w, req) {
  const q = new URLSearchParams(req.query ?? '');
  const say = (code, x) => ({ code, body: `${JSON.stringify(x)}\n` });
  const good = (data) => say(200, { status: 'success', data });
  const labels = (a) => ({ alertname: a.name, ...a.labels });
  const alert = (a) => ({ labels: labels(a), annotations: a.summary ? { summary: a.summary } : {}, state: 'firing', activeAt: w.now().toISOString(), value: a.v.toExponential().replace(/e([+-])(\d)$/, 'e$10$2') });
  if (req.path === '/api/v1/query') {
    const at = w.now().getTime() / 1000;
    try {
      const v = query(w, q.get('query') ?? '');
      return good(Array.isArray(v) ? { resultType: 'vector', result: v.map((s) => ({ metric: { ...(s.name ? { __name__: s.name } : {}), ...s.labels }, value: [at, number(s.v)] })) } : { resultType: 'scalar', result: [at, number(v)] });
    } catch (e) { if (!(e instanceof CmdError)) throw e; return say(400, { status: 'error', errorType: 'bad_data', error: `invalid parameter "query": ${e.message.replace('query failed: bad_data: ', '')}` }); }
  }
  if (req.path === '/api/v1/alerts') return good({ alerts: firing(w).map(alert) });
  if (req.path === '/api/v1/rules') return good({ groups: w.alerts.rules.length ? [{ name: w.alerts.rules[0].group, file: `${RULE_DIR}/${w.alerts.rules[0].file}`, rules: w.alerts.rules.map((r) => { const alerts = firing(w).filter((a) => a.name === r.name).map(alert); return { state: alerts.length ? 'firing' : 'inactive', name: r.name, query: r.expr.trim(), labels: r.labels, annotations: r.annotations, alerts, health: 'ok', type: 'alerting' }; }) }] : [] });
  return null;
}

const RULE_DIR = '/etc/prometheus/rules';
export const prom = {
  promtool({ w, args }) {
    const { _ } = getopt(args);
    if (_[0] === 'query' && _[1] === 'instant') {
      if (!/^https?:\/\/localhost:9090\/?$/.test(_[2] ?? '')) fail('usage: promtool query instant http://localhost:9090 \'<query>\'');
      if (w.services.prometheus?.state !== 'active') fail('query error: Post "http://localhost:9090/api/v1/query": connection refused');
      const v = query(w, _[3] ?? fail('a query is required'));
      return Array.isArray(v) ? v.map(show).join('\n') || '(empty result)' : `scalar: ${v}`;
    }
    if (_[0] === 'check' && _[1] === 'rules') { let out = ''; for (const p of _.slice(2)) { const c = checkRules(w.fs.read(w.path(p))); if (c.err) return { out: `Checking ${p}`, err: `  FAILED:\n${c.err}`, code: 1 }; out += `Checking ${p}\n  SUCCESS: ${c.rules.length} rules found\n`; } return out; }
    return fail("Modelled here: promtool query instant http://localhost:9090 '<query>' and promtool check rules <file>");
  },
  'prom-reload': ({ w }) => {
    const rules = [];
    for (const n of w.fs.exists(RULE_DIR) ? w.fs.list(RULE_DIR).filter((x) => /\.ya?ml$/.test(x)) : []) { const c = checkRules(w.fs.get(`${RULE_DIR}/${n}`).c); if (c.err) fail(`failed to reload config: ${n}: ${c.err}`); rules.push(...c.rules.map((r) => ({ ...r, file: n }))); }
    w.alerts.rules = rules;
    return '';
  },
  amtool: ({ w }) => { const a = firing(w); return a.length ? table([['ALERTNAME', 'LABELS', 'SUMMARY', 'STATE'], ...a.map((x) => [x.name, Object.entries(x.labels).map((l) => l.join('=')).join(' ') || '-', x.summary || '-', 'active'])]) : 'No alerts are firing.'; },
  metrics: ({ w }) => [...new Set(w.metrics.map((m) => m.name))].map((n) => { const s = w.metrics.filter((m) => m.name === n); return `${n}  (${s.length} series, labels: ${Object.keys(s[0].labels).join(', ')})`; }).join('\n') || 'No metrics in this environment.',
};
