import { getopt } from './shell.js';
import { absent, noCommand } from './guard.js';
import { CmdError, basename, dirname, resolvePath, globToRe } from './vfs.js';
import { table, human, servicePort, configPort, readConfig, COMMANDS } from './util.js';
import { sedProgram, runAwk, posix, format } from './text.js';

const lines = (s) => { const l = s.split('\n'); if (l[l.length - 1] === '') l.pop(); return l; };
const fail = (m, code = 1) => { throw new CmdError(m, code); };

// Every tool has its own words for a file it cannot read.
const opens = (f, why) => (why.startsWith('Is a') ? `error reading '${f}': ${why}` : `cannot open '${f}' for reading: ${why}`);
const READ = {
  head: opens, tail: opens,
  tac: (f, why) => `failed to open '${f}' for reading: ${why}`,
  sort: (f, why) => (why.startsWith('Is a') ? `read failed: ${f}: ${why}` : `cannot read: ${f}: ${why}`),
  sed: (f, why) => (why.startsWith('Is a') ? `couldn't edit ${f}: not a regular file` : `can't read ${f}: ${why}`),
  awk: (f, why) => `cannot open "${f}" (${why})`,
  more: (f, why) => `cannot open ${f}: ${why}`,
};
// Works through every name like the real tools do: a problem with one does not stop the others.
function each(w, name, list, fn) {
  let out = '';
  let code = 1;
  const bad = [];
  for (const x of list) {
    try { out += fn(x) ?? ''; } catch (e) {
      if (!(e instanceof CmdError)) throw e;
      const p = w.path(x);
      bad.push(p === '/' ? e.message : e.message.replaceAll(p, x));
      code = e.code;
    }
  }
  if (bad.length) { const e = new CmdError(bad.join(`\n${name}: `), code); e.out = out; throw e; }
  return { out };
}

// Text from file operands, or stdin when there are none.
function input({ w, stdin, name }, files) {
  if (!files.length) { if (stdin == null) fail(`simulator: the real ${name} now waits for text from your keyboard, until Ctrl+C or Ctrl+D. That is not simulated.`); return stdin; }
  const say = READ[name] ?? ((f, why) => `${f}: ${why}`);
  return each(w, name, files, (f) => { if (f === '-') return stdin ?? ''; try { return readFile(w, f); } catch (e) { return fail(say(f, e.message.slice(e.message.lastIndexOf(': ') + 2)), ['sort', 'sed', 'awk'].includes(name) ? 2 : 1); } }).out;
}
export function readFile(w, f) {
  const p = w.path(f);
  try { return w.fs.read(p); } catch (e) { throw new CmdError(e.message.replace(p, f), e.code); }
}

export const modeStr = (n) => (n.t === 'd' ? 'd' : '-') + [6, 3, 0].map((s) => {
  const b = (n.m >> s) & 7;
  return (b & 4 ? 'r' : '-') + (b & 2 ? 'w' : '-') + (b & 1 ? 'x' : '-');
}).join('');

function applyMode(cur, spec) {
  if (/^[0-7]{1,4}$/.test(spec)) return parseInt(spec, 8);
  let m = cur;
  for (const part of spec.split(',')) {
    const x = /^([ugoa]*)([+\-=])([rwxX]*)$/.exec(part);
    if (!x) fail(`invalid mode: ‘${spec}’\nTry 'chmod --help' for more information.`);
    let bits = 0;
    for (const c of x[3]) bits |= { r: 4, w: 2, x: 1, X: 1 }[c];
    for (const who of (x[1] || 'a').replace('a', 'ugo')) {
      const s = { u: 6, g: 3, o: 0 }[who];
      if (x[2] === '+') m |= bits << s;
      else if (x[2] === '-') m &= ~(bits << s);
      else m = (m & ~(7 << s)) | (bits << s);
    }
  }
  return m;
}

function regex(pattern, f) {
  pattern = f.F ? pattern : posix(pattern);
  const src = f.F ? pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : f.E ? pattern : pattern.replace(/\\([|+?(){}])/g, '\u0002$1').replace(/(^|[^\u0002])([+?(){}|])/g, '$1\\$2').replaceAll('\u0002', '');
  try { return new RegExp(f.w ? `\\b(?:${src})\\b` : src, f.i ? 'i' : ''); } catch { return fail(`invalid pattern: ${pattern}`, 2); }
}

// ---- services -------------------------------------------------------------------------------

// Messages that the real program prints without its own name in front.
const raw = (m, code = 1, out = '') => { const e = new CmdError(m, code); e.raw = true; e.out = out; throw e; };

function svc(w, name, verb = 'status') {
  const s = w.services[(name ?? '').replace(/\.service$/, '')];
  const unit = `${name.replace(/\.service$/, '')}.service`;
  if (!s) {
    const [text, code] = {
      status: [`Unit ${unit} could not be found.`, 4], 'is-active': ['', 4], 'is-enabled': ['', 4], cat: [`No files found for ${unit}.`, 1],
      enable: [`Failed to enable unit: Unit ${unit} does not exist`, 1], disable: [`Failed to disable unit: Unit ${unit} does not exist`, 1],
    }[verb] ?? [`Failed to ${verb} ${unit}: Unit ${unit} not found.`, 5];
    raw(text, code, { 'is-active': 'inactive\n', 'is-enabled': 'not-found\n' }[verb]);
  }
  return s;
}

function log(w, s, msg) { s.log.push(`${stamp(w.now())} ${w.host} ${s.name}[${s.pid ?? '-'}]: ${msg}`); }
const stamp = (d) => d.toUTCString().slice(8, 11) + ' ' + d.toUTCString().slice(5, 7) + ' ' + d.toISOString().slice(11, 19);

function checkService(w, s) {
  for (const r of s.requires ?? []) {
    const bad = r.free ? w.disk.total - w.used() < r.free
      : r.owner ? w.fs.get(r.file)?.o !== r.owner
        : r.exec ? !((w.fs.get(r.exec)?.m ?? 0) & 0o100)
          : !new RegExp(r.re, 'm').test(w.fs.get(r.file)?.c ?? '');
    if (bad) return r.err;
  }
  const port = configPort(w, s);
  const clash = port && [...Object.values(w.services).filter((x) => x !== s && x.state === 'active' && servicePort(w, x) === port), ...w.procs.filter((p) => p.port === port)][0];
  if (clash) return `bind() to 0.0.0.0:${port} failed (98: Address already in use)`;
  return null;
}

export function startService(w, s) {
  if (s.state === 'active') return true;
  const err = checkService(w, s);
  if (err) {
    s.state = 'failed';
    log(w, s, err);
    log(w, s, 'Main process exited, code=exited, status=1/FAILURE');
    return false;
  }
  s.pid = 1000 + ((w.tick * 37 + s.name.length * 101) % 8000);
  s.state = 'active';
  readConfig(w, s);
  log(w, s, s.hello ?? `Started ${s.desc}.`);
  return true;
}

export function stopService(w, s) {
  if (s.state === 'active') log(w, s, `Stopped ${s.desc}.`);
  s.state = 'inactive';
  w.ghosts = w.ghosts.filter((g) => g.svc !== s.name);
}

const badConfig = (w, s) => (s.requires ?? []).find((r) => r.file && r.re && !new RegExp(r.re, 'm').test(w.fs.get(r.file)?.c ?? ''));

function allProcs(w) {
  const sv = Object.values(w.services).filter((s) => s.state === 'active').map((s) => ({ pid: s.pid ??= 700 + s.name.length * 13, user: s.user ?? 'root', cpu: s.cpu ?? 0.3, mem: s.mem ?? 1.1, cmd: s.exec ?? `/usr/sbin/${s.name}`, port: servicePort(w, s), name: s.name, svc: s }));
  return [{ pid: 1, user: 'root', cpu: 0, mem: 0.2, cmd: '/sbin/init', name: 'init' }, ...sv, ...w.procs.map((p) => ({ name: basename(p.cmd.split(' ')[0]), ...p }))].sort((a, b) => a.pid - b.pid);
}

function killProc(w, p) {
  if (w.user !== 'root' && p.user !== w.user) fail(`(${p.pid}) - Operation not permitted`);
  if (p.pid === 1) fail('(1) - Operation not permitted');
  if (p.svc) {
    stopService(w, p.svc);
    if (p.svc.restart) startService(w, p.svc);
    else p.svc.state = 'failed';
  } else w.procs = w.procs.filter((x) => x.pid !== p.pid);
}

function curl(ctx) {
  const { w, args } = ctx;
  const { f, all, _ } = getopt(args, 'X H d o w m data header request output max-time write-out connect-timeout u data-urlencode url');
  let url = _[0] ?? f.url;
  const data = [...(all.d ?? []), ...(all.data ?? []), ...(all['data-urlencode'] ?? []).map((x) => { const i = x.indexOf('='); return `${x.slice(0, i + 1)}${encodeURIComponent(x.slice(i + 1))}`; })].join('&');
  if (data && (f.G || f.get || /:9090\/api\//.test(url))) url += `${url.includes('?') ? '&' : '?'}${data}`;
  const method = f.X ?? f.request ?? (data && !f.G && !f.get ? 'POST' : 'GET');
  if (/:9090\/-\/reload/.test(url) && method === 'POST' && w.services.prometheus?.state === 'active') return COMMANDS['prom-reload']({ w, args: [] });
  const r = w.http(url, { headers: { ...(f.H ? { [String(f.H).split(':')[0].toLowerCase()]: String(f.H).split(':').slice(1).join(':').trim() } : {}) } });
  if (r.err) return { err: f.s && !f.S ? '' : `curl: (${r.exit}) ${r.err}`, code: r.exit };
  if ((f.f || f.fail) && r.code >= 400) return { err: `curl: (22) The requested URL returned error: ${r.code}`, code: 22 };
  const status = `HTTP/1.1 ${r.code} ${{ 200: 'OK', 400: 'Bad Request', 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable' }[r.code] ?? ''}\ncontent-type: text/html\n\n`;
  let body = f.I || f.head ? status : (f.i ? status : '') + r.body;
  const o = f.o ?? f.output;
  if (o) { if (o !== '/dev/null') w.fs.write(w.path(o), body); body = ''; }
  const wo = f.w ?? f['write-out'];
  if (wo) body += String(wo).replaceAll('%{http_code}', r.code).replaceAll('\\n', '\n');
  return body;
}

function walkFind(w, args) {
  const roots = [];
  while (args.length && !args[0].startsWith('-')) roots.push(args.shift());
  if (!roots.length) roots.push('.');
  const tests = [];
  let act = null;
  while (args.length) {
    const a = args.shift();
    if (a === '-name' || a === '-iname') { const re = globToRe(args.shift() ?? ''); tests.push((p) => re.test(basename(p))); }
    else if (a === '-type') { const t = args.shift(); tests.push((p) => w.fs.get(p).t === t); }
    else if (a === '-size') {
      const m = /^([+-]?)(\d+)([ckMG]?)$/.exec(args.shift() ?? '') ?? fail('invalid argument to `-size\'');
      const n = m[2] * { c: 1, k: 1e3, M: 1e6, G: 1e9, '': 512 }[m[3]];
      tests.push((p) => { const s = w.fs.size(p); return w.fs.get(p).t === 'f' && (m[1] === '+' ? s > n : m[1] === '-' ? s < n : s === n); });
    } else if (a === '-perm') { const m = args.shift(); const v = parseInt(m.replace(/^[-/]/, ''), 8); tests.push((p) => (m[0] === '-' ? (w.fs.get(p).m & v) === v : m[0] === '/' ? !!(w.fs.get(p).m & v) : w.fs.get(p).m === v)); }
    else if (a === '-user') { const u = args.shift(); tests.push((p) => w.fs.get(p).o === u); }
    else if (a === '-maxdepth') { const d = Number(args.shift()); tests.push((p, r) => p.slice(r.length).split('/').filter(Boolean).length <= d); }
    else if (a === '-delete') act = 'delete';
    else if (a === '-exec') { act = args.splice(0, args.findIndex((x) => x === ';' || x === '+') + 1).slice(0, -1); }
    else if (a !== '-print') fail(`unknown predicate \`${a}'`);
  }
  const hits = [];
  for (const r of roots) {
    const abs = w.path(r);
    if (!w.fs.exists(abs)) fail(`‘${r}’: No such file or directory`);
    for (const p of w.fs.walk(abs)) if (tests.every((t) => t(p, abs))) hits.push([p, r.replace(/\/$/, '') + p.slice(abs === '/' ? 0 : abs.length) || '/']);
  }
  if (act === 'delete') { for (const [p] of hits.reverse()) removePath(w, p); return ''; }
  if (act) return hits.map(([, s]) => w.runArgv(act.map((x) => x.replace('{}', s)))).reduce((a, r) => ({ out: a.out + r.out, err: a.err + r.err, code: r.code }), { out: '', err: '', code: 0 });
  return hits.map((h) => h[1]).join('\n');
}

// Deleting a file that a process still holds open does not free its space.
function removePath(w, p) {
  const sizes = w.fs.walk(p).filter((k) => w.fs.get(k).t === 'f').map((k) => [k, w.fs.size(k)]);
  w.fs.remove(p);
  for (const [k, size] of sizes) {
    const holder = Object.values(w.services).find((s) => s.state === 'active' && s.open?.includes(k));
    if (holder) w.ghosts.push({ path: k, size, svc: holder.name });
  }
}

function sed(ctx) {
  const { w } = ctx;
  const args = ctx.args.map((a) => (/^-i./.test(a) && !/^-i[nEre]+$/.test(a) ? `--in-place=${a.slice(2)}` : a));
  const { f, all, _ } = getopt(args, 'e expression f file');
  if (f.f || f.file) fail('simulator: sed -f is real, but this site does not simulate it.');
  const scripts = [...(all.e ?? []), ...(all.expression ?? [])];
  if (!scripts.length) scripts.push(_.shift());
  const run = sedProgram(scripts, { quiet: f.n || f.quiet || f.silent, ext: f.E || f.r || f['regexp-extended'], regex });
  const place = f['in-place'];
  if (!f.i && !place) return run(input(ctx, _));
  if (!_.length) fail('no input files');
  return each(w, 'sed', _, (file) => {
    let text;
    try { text = readFile(w, file); } catch (e) { fail(READ.sed(file, e.message.slice(e.message.lastIndexOf(': ') + 2)), 4); }
    if (typeof place === 'string') w.fs.write(w.path(place.includes('*') ? place.replaceAll('*', basename(file)) : file + place), text);
    w.fs.write(w.path(file), run(text).out);
  });
}

function awk(ctx) {
  const { w } = ctx;
  const { f, all, _ } = getopt(ctx.args, 'F v f');
  const src = all.f ? all.f.map((x) => readFile(w, x)).join('\n') : _.shift() ?? raw('usage: awk [-F fs][-v var=value][prog | -f progfile][file ...]', 2);
  const vars = (all.v ?? []).map((x) => { const m = /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(x) ?? fail(`improper assignment: -v ${x}`, 2); return [m[1], m[2]]; });
  const open = new Set();
  const write = (name, text, more) => { const p = w.path(name); if (p === '/dev/null') return; w.fs.write(p, text, more || open.has(p)); open.add(p); };
  const files = _.map((x) => { const m = /^([A-Za-z_]\w*)=([\s\S]*)$/.exec(x); return m ? { set: [m[1], m[2]] } : { name: x, read: () => input(ctx, [x]) }; });
  if (!files.some((x) => x.read)) files.push({ name: '', read: () => input(ctx, []) });
  return runAwk(src, { fs: f.F, vars, files, write });
}

export const linux = {
  help: () => HELP,
  man: ({ args }) => HELP_DETAIL[args[0]] ?? (args.length ? Object.hasOwn(COMMANDS, args.at(-1)) ? raw(absent(`man ${args.at(-1)}`)) : { err: `No manual entry for ${args.at(-1)}`, code: 16 } : { err: "What manual page do you want?\nFor example, try 'man man'.", code: 1 }),
  true: () => '', false: () => ({ code: 1 }), ':': () => '',
  clear: ({ w }) => { w.clear = true; return ''; },
  pwd: ({ w }) => w.cwd,
  whoami: ({ w }) => w.user,
  id: ({ w }) => (w.user === 'root' ? 'uid=0(root) gid=0(root) groups=0(root)' : `uid=1000(${w.user}) gid=1000(${w.user}) groups=1000(${w.user}),27(sudo)`),
  hostname: ({ w }) => w.host,
  uname: ({ w, args }) => (args.includes('-a') ? `Linux ${w.host} 6.8.0-sim x86_64 GNU/Linux` : 'Linux'),
  date: ({ w }) => { const [day, d, mon, y, time] = w.now().toUTCString().replace(',', '').split(' '); return `${day} ${mon} ${String(Number(d)).padStart(2)} ${time} UTC ${y}`; },
  sleep: ({ w, args }) => {
    if (!args.length) raw("sleep: missing operand\nTry 'sleep --help' for more information.");
    const bad = args.filter((a) => !/^(\d+\.?\d*|\.\d+)[smhd]?$/.test(a));
    if (bad.length) raw(`${bad.map((a) => `sleep: invalid time interval ‘${a}’`).join('\n')}\nTry 'sleep --help' for more information.`);
    const seconds = args.reduce((n, a) => n + parseFloat(a) * ({ m: 60, h: 3600, d: 86400 }[a.at(-1)] ?? 1), 0);
    w.pass(Math.min(100, Math.ceil(seconds / 20)));
    return '';
  },
  uptime: ({ w }) => { const c = allProcs(w).reduce((a, p) => a + p.cpu, 0) / 100; return ` ${w.now().toISOString().slice(11, 19)} up 41 days,  2 users,  load average: ${(c * 1.1).toFixed(2)}, ${c.toFixed(2)}, ${(c * 0.8).toFixed(2)}`; },
  cd: ({ w, args }) => {
    if (args.length > 1) fail('too many arguments');
    const to = args[0] === '-' ? w.env.OLDPWD ?? w.cwd : w.path(args[0] ?? w.env.HOME);
    if (!w.fs.exists(to)) fail(`${args[0]}: No such file or directory`);
    if (!w.fs.isDir(to)) fail(`${args[0]}: Not a directory`);
    if (!w.fs.can(to, 1)) fail(`${args[0]}: Permission denied`);
    w.env.OLDPWD = w.cwd;
    w.cwd = to;
    return '';
  },
  echo: ({ args }) => {
    let e = false;
    let n = false;
    while (/^-[ne]+$/.test(args[0] ?? '')) { const a = args.shift(); e ||= a.includes('e'); n ||= a.includes('n'); }
    const t = args.join(' ');
    return { out: (e ? t.replaceAll('\\n', '\n').replaceAll('\\t', '\t') : t) + (n ? '' : '\n') };
  },
  printf: ({ args }) => {
    if (!args.length) raw('bash: printf: usage: printf [-v var] format [arguments]', 2);
    const f = args[0].replace(/\\([ntr\\"'0])/g, (m, c) => ({ n: '\n', t: '\t', r: '\r', 0: '\0' }[c] ?? c));
    const slots = (f.replaceAll('%%', '').match(/%[-+ 0#]*[\d*]*(?:\.\d*)?[a-zA-Z]/g) ?? []).length;
    const rest = args.slice(1);
    let out = '';
    // The format is used again until every argument is printed.
    do out += format(f.replace(/%b/g, '%s'), slots ? rest.splice(0, slots) : []); while (slots && rest.length);
    return { out };
  },
  ls: ({ w, args }) => {
    const { f, _ } = getopt(args);
    const row = (p, name) => {
      const n = w.fs.get(p);
      return [modeStr(n), n.t === 'd' ? 2 : 1, n.o, n.g ?? n.o, f.h ? human(w.fs.size(p)) : w.fs.size(p), 'Jan 04 09:00', name];
    };
    const show = (names, dir) => {
      if (f.S) names.sort((a, b) => w.fs.size(resolvePath(b, dir)) - w.fs.size(resolvePath(a, dir)));
      return f.l ? table(names.map((n) => row(resolvePath(n, dir), n)), 1) : names.join(f['1'] ? '\n' : '  ');
    };
    const targets = _.length ? _ : ['.'];
    const out = [];
    const files = targets.filter((t) => { const p = w.path(t); if (!w.fs.exists(p)) fail(`cannot access '${t}': No such file or directory`, 2); return !w.fs.isDir(p) || f.d; });
    if (files.length) out.push(show(files, w.cwd));
    for (const t of targets.filter((x) => !files.includes(x))) {
      const p = w.path(t);
      if (!w.fs.can(p, 4)) fail(`cannot open directory '${t}': Permission denied`, 2);
      const names = w.fs.list(p).filter((n) => f.a || f.A || !n.startsWith('.'));
      out.push((targets.length > 1 ? `${t}:\n` : '') + show(names, p));
    }
    return out.join('\n');
  },
  tree: ({ w, args }) => {
    const root = w.path(args[0] ?? '.');
    if (!w.fs.isDir(root)) return { out: `${args[0]}  [error opening dir]\n\n0 directories, 0 files`, code: 2 };
    const rec = (d, pre) => w.fs.list(d).filter((n) => !n.startsWith('.')).flatMap((n, i, a) => {
      const last = i === a.length - 1;
      const p = resolvePath(n, d);
      return [pre + (last ? '`-- ' : '|-- ') + n, ...(w.fs.isDir(p) ? rec(p, pre + (last ? '    ' : '|   ')) : [])];
    });
    return [args[0] ?? '.', ...rec(root, '')].join('\n');
  },
  cat: (c) => { const { f, _ } = getopt(c.args); const t = input(c, _); return { out: f.n ? lines(t).map((l, i) => `${String(i + 1).padStart(6)}  ${l}`).join('\n') + '\n' : t }; },
  less: (c) => input(c, c.args), more: (c) => input(c, c.args),
  tac: (c) => lines(input(c, c.args)).reverse().join('\n'),
  head: (c) => { const { f, _ } = getopt(c.args.map((a) => a.replace(/^-(\d+)$/, '--lines=$1')), 'n lines c'); if (!/^[+-]?\d+$/.test(f.n ?? f.lines ?? 10)) fail(`invalid number of lines: ‘${f.n ?? f.lines}’`); return lines(input(c, _)).slice(0, Number(f.n ?? f.lines ?? 10)).join('\n'); },
  tail: (c) => {
    const { f, _ } = getopt(c.args.map((a) => a.replace(/^-(\d+)$/, '--lines=$1')), 'n lines c');
    const n = String(f.n ?? f.lines ?? 10);
    if (!/^[+-]?\d+$/.test(n)) fail(`invalid number of lines: ‘${n}’`);
    const l = lines(input(c, _));
    return n[0] === '+' ? l.slice(Number(n) - 1).join('\n') : (Number(n) ? l.slice(-Number(n)) : []).join('\n');
  },
  wc: (c) => {
    const { f, _ } = getopt(c.args);
    const t = input(c, _);
    const v = [lines(t).length, t.split(/\s+/).filter(Boolean).length, t.length];
    const pick = f.l ? [v[0]] : f.w ? [v[1]] : f.c ? [v[2]] : v;
    return pick.join(' ') + (_.length ? ' ' + _.join(' ') : '');
  },
  sort: (c) => {
    const { f, _ } = getopt(c.args, 'k t');
    const key = (l) => { const k = f.k ? (f.t ? l.split(f.t) : l.trim().split(/\s+/))[parseInt(f.k, 10) - 1] ?? '' : l; return f.n || f.h ? parseFloat(k) * (f.h ? { K: 1e3, M: 1e6, G: 1e9 }[/[KMG]/.exec(k)?.[0]] ?? 1 : 1) || 0 : k; };
    let l = lines(input(c, _)).sort((a, b) => { const x = key(a); const y = key(b); return x < y ? -1 : x > y ? 1 : 0; });
    if (f.r) l.reverse();
    if (f.u) l = [...new Set(l)];
    return l.join('\n');
  },
  uniq: (c) => {
    const { f, _ } = getopt(c.args);
    const g = [];
    for (const l of lines(input(c, _))) { if (g.length && g[g.length - 1][0] === l) g[g.length - 1][1]++; else g.push([l, 1]); }
    return g.filter((x) => !f.d || x[1] > 1).map(([l, n]) => (f.c ? `${String(n).padStart(7)} ${l}` : l)).join('\n');
  },
  cut: (c) => {
    const { f, _ } = getopt(c.args, 'd f c');
    const pick = (a) => String(f.f ?? f.c ?? '1').split(',').flatMap((r) => { const [s, e] = r.split('-'); return a.slice((s || 1) - 1, r.includes('-') ? e || undefined : s); });
    return lines(input(c, _)).map((l) => (f.c ? pick([...l]).join('') : pick(l.split(f.d ?? '\t')).join(f.d ?? '\t'))).join('\n');
  },
  tr: ({ args, stdin }) => {
    const { f, _ } = getopt(args);
    const ex = (s) => (s ?? '').replaceAll('\\n', '\n').replace(/(.)-(.)/g, (m, a, b) => { let o = ''; for (let i = a.charCodeAt(0); i <= b.charCodeAt(0); i++) o += String.fromCharCode(i); return o; });
    const [a, b] = _.map(ex);
    if (f.d) return { out: [...(stdin ?? '')].filter((ch) => !a.includes(ch)).join('') };
    return { out: [...(stdin ?? '')].map((ch) => { const i = a.indexOf(ch); return i < 0 ? ch : b[Math.min(i, b.length - 1)]; }).join('') };
  },
  grep: (c) => {
    const { w } = c;
    const { f, _ } = getopt(c.args, 'e A B C m');
    if (c.args.some((a) => /^(--file|-[a-zA-Z]*f)/.test(a))) raw(absent('grep -f'));
    const re = regex(f.e ?? f.regexp ?? _.shift() ?? '', f);
    const rec = f.r || f.R;
    let files = _;
    let err = '';
    if (rec) files = (_.length ? _ : ['.']).flatMap((r) => { const a = w.path(r); if (!w.fs.exists(a)) { err += `grep: ${r}: No such file or directory\n`; return []; } return w.fs.walk(a).filter((p) => !w.fs.isDir(p) && !p.includes('/.git/')).map((p) => (r === '/' ? p : r.replace(/\/$/, '') + p.slice(a.length))); });
    const src = files.length ? files.flatMap((x) => { try { return [[x, readFile(w, x)]]; } catch (e) { if (!(e instanceof CmdError)) throw e; err += `grep: ${e.message}\n`; return []; } }) : [[null, input(c, [])]];
    const many = files.length > 1 || rec;
    const A = Number(f.A ?? f.C ?? 0);
    const B = Number(f.B ?? f.C ?? 0);
    const out = [];
    let n = 0;
    for (const [name, text] of src) {
      const l = lines(text);
      const hit = l.map((x) => re.test(x) !== !!f.v);
      const count = hit.filter(Boolean).length;
      n += count;
      const pre = many ? `${name}:` : '';
      if (f.c) out.push(pre + count);
      else if (f.l) { if (count) out.push(name); }
      else if (f.o) l.forEach((x) => out.push(...(x.match(new RegExp(re.source, re.flags + 'g')) ?? []).map((m) => pre + m)));
      else l.forEach((x, i) => { if (hit.slice(Math.max(0, i - A), i + B + 1).some(Boolean)) out.push(pre + (f.n ? `${i + 1}:` : '') + x); });
    }
    return { out: f.q ? '' : out.length ? out.join('\n') + '\n' : '', err, code: err ? 2 : n ? 0 : 1 };
  },
  egrep: (c) => linux.grep({ ...c, args: ['-E', ...c.args] }),
  sed, awk,
  tee: ({ w, args, stdin }) => { const { f, _ } = getopt(args); try { each(w, 'tee', _, (p) => { w.fs.write(w.path(p), stdin ?? '', f.a); }); } catch (e) { e.out = stdin ?? ''; throw e; } return { out: stdin ?? '' }; },
  xargs: ({ w, args, stdin }) => w.runArgv([...(args.length ? args : ['echo']), ...(stdin ?? '').split(/\s+/).filter(Boolean)]),
  diff: ({ w, args }) => { const { _ } = getopt(args); const [a, b] = _.map((x) => { try { return readFile(w, x); } catch (e) { return fail(e.message, 2); } }); const r = COMMANDS['diff-text']({ a, b, an: _[0], bn: _[1] }); return { out: r, code: r ? 1 : 0 }; },
  mkdir: ({ w, args }) => { const { f, _ } = getopt(args); return each(w, 'mkdir', _, (p) => { try { w.fs.mkdir(w.path(p), f.p); } catch (e) { e.message = e.message.replace(/'(.*)'/, '‘$1’'); throw e; } }); },
  rmdir: ({ w, args }) => { const { _ } = getopt(args); return each(w, 'rmdir', _, (p) => { const a = w.path(p); if (!w.fs.isDir(a) || w.fs.list(a).length) fail(`failed to remove '${p}': ${!w.fs.exists(a) ? 'No such file or directory' : w.fs.isDir(a) ? 'Directory not empty' : 'Not a directory'}`); w.fs.remove(a); }); },
  touch: ({ w, args }) => each(w, 'touch', getopt(args)._, (p) => { if (w.fs.exists(w.path(p))) return; try { w.fs.write(w.path(p), ''); } catch (e) { fail(`cannot touch '${p}': ${e.message.slice(e.message.lastIndexOf(': ') + 2)}`); } }),
  rm: ({ w, args }) => {
    const { f, _ } = getopt(args);
    return each(w, 'rm', _, (x) => {
      const p = w.path(x);
      if (!w.fs.exists(p)) { if (f.f) return; fail(`cannot remove '${x}': No such file or directory`); }
      if (w.fs.isDir(p) && !f.r && !f.R && !f.recursive) fail(`cannot remove '${x}': Is a directory`);
      if (p === '/') fail("it is dangerous to operate recursively on '/'\nrm: use --no-preserve-root to override this failsafe");
      removePath(w, p);
    });
  },
  cp: ({ w, args }) => {
    const { f, _ } = getopt(args);
    const as = _.pop();
    const to = w.path(as);
    return each(w, 'cp', _, (x) => { if (w.fs.isDir(w.path(x)) && !f.r && !f.R && !f.a && !f.recursive) fail(`-r not specified; omitting directory '${x}'`); try { w.fs.copy(w.path(x), to); } catch (e) { e.message = (to === '/' ? e.message : e.message.replaceAll(to, as)).replace('cannot create \'', 'cannot create regular file \''); throw e; } });
  },
  mv: ({ w, args }) => {
    const { _ } = getopt(args);
    const as = _.pop();
    const to = w.path(as);
    return each(w, 'mv', _, (x) => {
      const p = w.path(x);
      if (w.fs.exists(p) && !w.fs.can(dirname(p), 2)) fail(`cannot move '${x}' to '${as}': Permission denied`);
      try { w.fs.copy(p, to, true); } catch (e) { e.message = e.message.replace(/^cannot create '.*'/, `cannot move '${x}' to '${as}'`); if (to !== '/') e.message = e.message.replaceAll(to, as); throw e; }
    });
  },
  truncate: ({ w, args }) => { const { f, _ } = getopt(args, 's size'); if (Number(f.s ?? f.size) !== 0) fail('simulator: only truncate -s 0 is simulated'); for (const p of _) w.fs.write(w.path(p), ''); return ''; },
  find: ({ w, args }) => walkFind(w, [...args]),
  chmod: ({ w, args }) => {
    const { f, _ } = getopt(args.map((a) => (/^-[rwx]+$/.test(a) ? 'a' + a : a)));
    const spec = _.shift();
    applyMode(0, spec);
    return each(w, 'chmod', _, (x) => {
      const p = w.path(x);
      if (!w.fs.exists(p)) fail(`cannot access '${x}': No such file or directory`);
      for (const k of f.R ? w.fs.walk(p) : [p]) {
        const n = w.fs.get(k);
        if (w.user !== 'root' && n.o !== w.user) fail(`changing permissions of '${x}': Operation not permitted`);
        n.m = applyMode(n.m, spec);
      }
    });
  },
  chown: ({ w, args }) => {
    const { f, _ } = getopt(args);
    if (w.user !== 'root') fail(`changing ownership of '${_[1]}': Operation not permitted`);
    const [o, g] = _.shift().split(':');
    return each(w, 'chown', _, (x) => { for (const k of f.R ? w.fs.walk(w.path(x)) : [w.path(x)]) {
      const n = w.fs.get(k) ?? fail(`cannot access '${x}': No such file or directory`);
      if (o) n.o = o;
      if (g != null) n.g = g || o;
    } });
  },
  stat: ({ w, args }) => args.filter((a) => a[0] !== '-').map((x) => { const n = w.fs.get(w.path(x)) ?? fail(`cannot stat '${x}': No such file or directory`); return `  File: ${x}\n  Size: ${w.fs.size(w.path(x))}\nAccess: (${(n.m & 0o7777).toString(8).padStart(4, '0')}/${modeStr(n)})  Uid: ${n.o}  Gid: ${n.g ?? n.o}`; }).join('\n'),
  file: ({ w, args }) => args.map((x) => `${x}: ${w.fs.isDir(w.path(x)) ? 'directory' : readFile(w, x).startsWith('#!') ? 'script, ASCII text executable' : 'ASCII text'}`).join('\n'),
  basename: ({ args }) => basename(args[0] ?? ''), dirname: ({ args }) => dirname(args[0] ?? ''),
  env: ({ w }) => Object.entries(w.env).map(([k, v]) => `${k}=${v}`).join('\n'),
  printenv: ({ w, args }) => (args[0] ? (args[0] in w.env ? w.env[args[0]] : { code: 1 }) : linux.env({ w })),
  export: ({ w, args }) => { for (const a of args) { if (!/^[A-Za-z_]\w*(=|$)/.test(a) && a !== '-p') fail(`\`${a}': not a valid identifier`); const i = a.indexOf('='); if (i > 0) w.env[a.slice(0, i)] = a.slice(i + 1); } return ''; },
  unset: ({ w, args }) => { for (const a of args) delete w.env[a]; return ''; },
  which: ({ args }) => (Object.hasOwn(COMMANDS, args[0]) ? `/usr/bin/${args[0]}` : { code: 1 }),
  set: ({ w, args }) => { if (args.some((a) => /^-\w*e/.test(a))) w.strict = true; return ''; },
  exit: ({ w, args }) => { w.exited = true; return { code: Number(args[0] ?? 0) }; },
  test: ({ w, args }) => {
    const [a, b, c] = args;
    const p = b != null ? w.path(b) : '';
    const ok = { '-f': () => w.fs.get(p)?.t === 'f', '-d': () => w.fs.isDir(p), '-e': () => w.fs.exists(p), '-x': () => !!(w.fs.get(p)?.m & 0o111), '-s': () => w.fs.get(p) && w.fs.size(p) > 0, '-n': () => !!b, '-z': () => !b }[a];
    return { code: (ok ? ok() : { '=': a === c, '==': a === c, '!=': a !== c, '-eq': +a === +c, '-gt': +a > +c, '-lt': +a < +c }[b] ?? !!a) ? 0 : 1 };
  },
  '[': (c) => linux.test({ ...c, args: c.args.slice(0, -1) }),
  sudo: ({ w, args, stdin }) => {
    const { f } = getopt(args.slice(0, 1));
    if (f.i || f.s || args[0] === 'su') { w.user = w.fs.user = 'root'; return ''; }
    if (!args.length) raw('usage: sudo -h | -K | -k | -V\nusage: sudo [-ABkNnS] [-u user] [VAR=value] [-i | -s] [command [arg ...]]');
    if (w.noSudo) raw(`${w.user} is not in the sudoers file.`);
    if (!args[0].includes('/') && (args[0] === 'cd' || (!Object.hasOwn(COMMANDS, args[0]) && noCommand(args[0]).err.startsWith('bash')))) fail(`${args[0]}: command not found`);
    const prev = w.user;
    w.user = w.fs.user = 'root';
    try { return w.runArgv(args, stdin); } finally { w.user = w.fs.user = prev; }
  },
  sh: (c) => shellCmd(c), bash: (c) => shellCmd(c),
  source: ({ w, args }) => { if (!args[0]) raw('bash: source: filename argument required\nsource: usage: source [-p path] filename [arguments]', 2); let text; try { text = readFile(w, args[0]); } catch (e) { raw(`bash: ${e.message}`); } return w.runScript(text); },
  ps: ({ w, args }) => {
    const all = args.join('').replace(/-/g, '');
    if (args.some((a) => /^-[a-zA-Z]*[BDEIJKQRWXYbivz]/.test(a))) raw("error: unsupported SysV option\n\nUsage:\n ps [options]\n\n Try 'ps --help <simple|list|output|threads|misc|all>'\n  or 'ps --help <s|l|o|t|m|a>'\n for additional help text.\n\nFor more details see ps(1).");
    const p = allProcs(w).filter((x) => /[aeA]/.test(all) || x.user === w.user);
    return /u/.test(all) ? table([['USER', 'PID', '%CPU', '%MEM', 'COMMAND'], ...p.map((x) => [x.user, x.pid, x.cpu.toFixed(1), x.mem.toFixed(1), x.cmd])]) : table([['UID', 'PID', 'CMD'], ...p.map((x) => [x.user, x.pid, x.cmd])]);
  },
  top: ({ w }) => linux.uptime({ w }) + '\n\n' + table([['PID', 'USER', '%CPU', '%MEM', 'COMMAND'], ...allProcs(w).sort((a, b) => b.cpu - a.cpu).map((x) => [x.pid, x.user, x.cpu.toFixed(1), x.mem.toFixed(1), x.name])]),
  htop: ({ w }) => linux.top({ w }),
  pgrep: ({ w, args }) => { const { f, _ } = getopt(args); const h = allProcs(w).filter((p) => (f.f ? p.cmd : p.name).includes(_[0])); return { out: h.map((p) => (f.a || f.l ? `${p.pid} ${p.cmd}` : p.pid)).join('\n'), code: h.length ? 0 : 1 }; },
  kill: ({ w, args }) => { const pids = args.filter((x) => !x.startsWith('-')); if (!pids.length) raw('kill: usage: kill [-s sigspec | -n signum | -sigspec] pid | jobspec ... or kill -l [sigspec]', 2); for (const a of pids) if (!/^\d+$/.test(a)) fail(`${a}: arguments must be process or job IDs`); for (const a of pids) killProc(w, allProcs(w).find((p) => p.pid === Number(a)) ?? fail(`(${a}) - No such process`)); return ''; },
  pkill: ({ w, args }) => { const { f, _ } = getopt(args.filter((a) => !/^-(9|15|KILL|TERM)$/.test(a))); const h = allProcs(w).filter((p) => (f.f ? p.cmd : p.name).includes(_[0])); h.forEach((p) => killProc(w, p)); return { code: h.length ? 0 : 1 }; },
  killall: (c) => { const r = linux.pkill(c); return r.code ? { err: `${c.args.at(-1)}: no process found`, code: 1 } : r; },
  df: ({ w, args }) => { const u = w.used(); const h = args.some((a) => /h/.test(a)); const v = (n) => (h ? human(n) : Math.round(n / 1024)); return table([['Filesystem', 'Size', 'Used', 'Avail', 'Use%', 'Mounted on'], [w.disk.dev, v(w.disk.total), v(Math.min(u, w.disk.total)), v(Math.max(0, w.disk.total - u)), `${Math.min(100, Math.ceil((u / w.disk.total) * 100))}%`, '/']]); },
  du: ({ w, args }) => {
    const { f, _ } = getopt(args, 'd max-depth');
    const depth = f.s ? 0 : Number(f.d ?? f['max-depth'] ?? 99);
    const fmt = (n) => (f.h ? human(n) : Math.ceil(n / 1024));
    return (_.length ? _ : ['.']).flatMap((r) => {
      const a = w.path(r);
      if (!w.fs.exists(a)) fail(`cannot access '${r}': No such file or directory`);
      const sum = (d) => w.fs.walk(d).reduce((t, k) => t + w.fs.size(k), 0);
      return w.fs.walk(a).filter((k) => k === a || ((w.fs.isDir(k) || f.a) && k.slice(a.length).split('/').filter(Boolean).length <= depth)).reverse().map((k) => `${fmt(sum(k))}\t${(r === '/' ? '' : r) + k.slice(a === '/' ? 0 : a.length)}`);
    }).join('\n');
  },
  free: ({ w }) => { const used = Math.min(97, allProcs(w).reduce((a, p) => a + p.mem, 0)) / 100; return table([['', 'total', 'used', 'free'], ['Mem:', '7.8Gi', `${(7.8 * used).toFixed(1)}Gi`, `${(7.8 * (1 - used)).toFixed(1)}Gi`]]); },
  lsof: ({ w, args }) => {
    const port = /:(\d+)/.exec(args.join(' '))?.[1];
    if (port) { const h = allProcs(w).filter((p) => p.port === Number(port)); return h.length ? table([['COMMAND', 'PID', 'USER', 'NAME'], ...h.map((p) => [p.name, p.pid, p.user, `TCP *:${port} (LISTEN)`])]) : { code: 1 }; }
    const open = Object.values(w.services).filter((s) => s.state === 'active').flatMap((s) => (s.open ?? []).filter((x) => w.fs.exists(x)).map((x) => [s.name, s.pid, s.user ?? 'root', w.fs.size(x), x]));
    const dead = w.ghosts.map((g) => [g.svc, w.services[g.svc]?.pid, w.services[g.svc]?.user ?? 'root', g.size, `${g.path} (deleted)`]);
    const only = args.some((a) => a.startsWith('+L'));
    return table([['COMMAND', 'PID', 'USER', 'SIZE', 'NAME'], ...(only ? [] : open), ...dead]);
  },
  ss: ({ w }) => table([['State', 'Local Address:Port', 'Process'], ...allProcs(w).filter((p) => p.port).map((p) => ['LISTEN', `0.0.0.0:${p.port}`, `users:(("${p.name}",pid=${p.pid}))`])]),
  netstat: ({ w }) => linux.ss({ w }),
  ping: ({ w, args }) => { const h = args.filter((a) => a[0] !== '-' && !/^\d+$/.test(a))[0]; const r = w.http(`http://${h}`); if (r.exit === 6) fail(`${h}: Name or service not known`, 2); return `64 bytes from ${h}: icmp_seq=1 ttl=64 time=0.42 ms`; },
  curl, wget: ({ w, args, ...r }) => {
    const rest = args.filter((a) => !/^-(q|qO-|O-|O)$/.test(a) && a !== '-');
    const url = rest.find((a) => a[0] !== '-') ?? raw('wget: missing URL\nUsage: wget [OPTION]... [URL]...\n\nTry `wget --help\' for more options.');
    const x = w.http(url);
    if (x.exit === 6) fail(`unable to resolve host address ‘${/^(?:\w+:\/\/)?([^/:]+)/.exec(url)[1]}’`, 4);
    if (x.err) raw(`Connecting to ${url}... failed: ${x.exit === 7 ? 'Connection refused' : x.err}.`, 4);
    if (x.code >= 400) raw(`ERROR ${x.code}: ${{ 403: 'Forbidden', 404: 'Not Found', 500: 'Internal Server Error', 502: 'Bad Gateway', 503: 'Service Unavailable' }[x.code] ?? ''}.`, 8);
    return curl({ ...r, w, args: rest });
  },
  systemctl: ({ w, args }) => {
    const { f, _ } = getopt(args.filter((a) => a !== '--no-pager' && a !== '--now').concat(args.includes('--now') ? ['--now'] : []));
    const [verb, ...names] = _;
    if (!verb || verb === 'list-units') return table([['UNIT', 'ACTIVE', 'DESCRIPTION'], ...Object.values(w.services).filter((s) => !(f.failed) || s.state === 'failed').map((s) => [`${s.name}.service`, s.state, s.desc])]);
    if (verb === 'daemon-reload') return '';
    if (!['status', 'start', 'stop', 'restart', 'reload', 'enable', 'disable', 'is-active', 'is-enabled', 'cat'].includes(verb)) raw(/^(show|edit|mask|unmask|kill|list-unit-files|list-timers|is-failed|reset-failed|poweroff|reboot|try-restart|reload-or-restart)$/.test(verb) ? absent(`systemctl ${verb}`) : `Unknown command verb '${verb}'.`);
    if (!names.length) raw(verb === 'status' ? absent('systemctl status without a name') : 'Too few arguments.');
    let out = '';
    for (const n of names) {
      const s = svc(w, n, verb);
      if (verb === 'status') {
        out += `${s.state === 'active' ? '●' : s.state === 'failed' ? '×' : '○'} ${s.name}.service - ${s.desc}\n     Loaded: loaded (/etc/systemd/system/${s.name}.service; ${s.enabled ? 'enabled' : 'disabled'})\n     Active: ${s.state === 'active' ? 'active (running)' : s.state === 'failed' ? 'failed (Result: exit-code)' : 'inactive (dead)'}\n${s.state === 'active' ? `   Main PID: ${s.pid ??= 700 + s.name.length * 13} (${s.name})\n` : ''}\n${s.log.slice(-5).join('\n')}\n`;
        if (s.state !== 'active') return { out, code: 3 };
        continue;
      }
      if (verb === 'is-active') return { out: s.state, code: s.state === 'active' ? 0 : 3 };
      if (verb === 'is-enabled') return { out: s.enabled ? 'enabled' : 'disabled', code: s.enabled ? 0 : 1 };
      if (verb === 'cat') { out += readFile(w, `/etc/systemd/system/${s.name}.service`); continue; }
      if (w.user !== 'root') raw(`Failed to ${verb} ${s.name}.service: Interactive authentication required.\nSee system logs and 'systemctl status ${s.name}.service' for details.`, 1);
      if (verb === 'enable' || verb === 'disable') {
        s.enabled = verb === 'enable';
        out += s.enabled ? `Created symlink '/etc/systemd/system/multi-user.target.wants/${s.name}.service' → '/etc/systemd/system/${s.name}.service'.\n` : `Removed '/etc/systemd/system/multi-user.target.wants/${s.name}.service'.\n`;
        if (!f.now) continue;
        if (!s.enabled) { stopService(w, s); continue; }
      } else if (verb === 'stop') { stopService(w, s); continue; }
      else if (verb === 'reload') { if (s.name === 'prometheus') return COMMANDS['prom-reload']({ w, args: [] }); if (s.state !== 'active') return { out, err: `${s.name}.service is not active, cannot reload.`, code: 1 }; if (badConfig(w, s)) return { out, err: `Job for ${s.name}.service failed.\nSee "systemctl status ${s.name}.service" and "journalctl -xeu ${s.name}.service" for details.`, code: 1 }; readConfig(w, s); continue; }
      else if (verb === 'restart') stopService(w, s);
      if (!startService(w, s)) return { out, err: `Job for ${s.name}.service failed because the control process exited with error code.\nSee "systemctl status ${s.name}.service" and "journalctl -xeu ${s.name}.service" for details.`, code: 1 };
      if (s.name === 'prometheus') COMMANDS['prom-reload']({ w, args: [] });
    }
    return out;
  },
  service: ({ w, args }) => linux.systemctl({ w, args: [args[1], args[0]] }),
  journalctl: ({ w, args }) => {
    const { f } = getopt(args, 'u n since p');
    const src = f.u ? w.services[String(f.u).replace(/\.service$/, '')]?.log ?? [] : Object.values(w.services).flatMap((s) => s.log);
    return src.slice(-(Number(f.n) || 200)).join('\n') || '-- No entries --';
  },
  nginx: ({ w, args }) => {
    const s = svc(w, 'nginx');
    const bad = badConfig(w, s);
    const signal = args[args.indexOf('-s') + 1];
    if (args.includes('-s') && ['reload', 'stop', 'quit'].includes(signal)) {
      if (bad) return { err: bad.err, code: 1 };
      if (s.state !== 'active') return { err: 'nginx: [error] open() "/run/nginx.pid" failed (2: No such file or directory)', code: 1 };
      if (w.user !== 'root') return { err: `nginx: [alert] kill(${s.pid ??= 700 + s.name.length * 13}, ${signal === 'reload' ? 1 : signal === 'stop' ? 15 : 3}) failed (1: Operation not permitted)`, code: 1 };
      if (signal === 'reload') readConfig(w, s); else stopService(w, s);
      return '';
    }
    if (!args.includes('-t')) fail('simulator: only nginx -t and nginx -s are simulated. systemctl starts it.');
    return bad ? { err: `${bad.err}\nnginx: configuration file /etc/nginx/nginx.conf test failed`, code: 1 } : { err: 'nginx: the configuration file /etc/nginx/nginx.conf syntax is ok\nnginx: configuration file /etc/nginx/nginx.conf test is successful' };
  },
  edit: ({ w, args }) => {
    const p = w.path(args.filter((a) => a[0] !== '-')[0] ?? fail('simulator: the editor needs a file name'));
    if (w.fs.isDir(p)) fail(`${p}: Is a directory`);
    if (w.fs.exists(p) ? !w.fs.can(p, 2) : !w.fs.can(dirname(p), 2)) fail(`${p}: Permission denied`);
    w.edit = { path: p, root: w.user === 'root' };
    return `Opening ${p} in the editor.`;
  },
  vi: (c) => linux.edit(c), vim: (c) => linux.edit(c), nano: (c) => linux.edit(c),
  base64: (c) => { const { f, _ } = getopt(c.args, 'w wrap'); const t = input(c, _); try { if (f.d || f.D || f.decode) return { out: atob(t.trim()) }; const wide = Number(f.w ?? f.wrap ?? 76); const b = btoa(t); return wide ? b.replace(new RegExp(`(.{${wide}})(?=.)`, 'g'), '$1\n') : { out: b }; } catch { return fail('invalid input'); } },
  history: ({ w }) => (w.history ?? []).map((h, i) => `${String(i + 1).padStart(5)}  ${h}`).join('\n'),
};

function shellCmd({ w, args, stdin }) {
  const { f, _ } = getopt(args.map((a) => (a === '-lc' ? '-c' : a)), 'c');
  if (f.c != null) return w.runScript(f.c);
  if (_[0]) return w.runShellFile(w.path(_[0]), _.slice(1));
  if (stdin != null) return w.runScript(stdin);
  return '';
}

export function makeService(name, o = {}) {
  return { name, desc: `${name} service`, state: 'active', enabled: true, user: 'root', log: [], ...o };
}

const HELP = `Practice shell. Everything below runs against a simulated system, so nothing you do can break your machine.

Files      ls cd pwd cat head tail less tree find mkdir touch cp mv rm chmod chown stat diff edit
Text       grep sed awk sort uniq cut wc tr tee xargs echo printf base64
System     ps top kill pkill df du free ss lsof systemctl journalctl sudo env export curl uptime
Git        git init, add, commit, log, diff, branch, switch, merge, rebase, stash, reset, revert, push...
Docker     docker build, run, ps, logs, exec, images, inspect, network, volume, compose...
Kubernetes kubectl get, describe, logs, apply, scale, rollout, set, expose, exec, edit...
AWS        aws iam, s3, s3api, ec2, elbv2, autoscaling, cloudwatch, lambda, logs, rds, sts, with --query, --filters and --output
Terraform  terraform init, plan, apply, state, import, output, destroy
CI/CD      gh run list, gh run view --log-failed, gh secret set. Pushing a branch starts workflows
Monitoring promtool query instant, promtool check rules, amtool alert

Pipes, redirects, &&, ||, $VARS, $(...), globs and heredocs work. Open files with: edit <file>
Tab completes, Up recalls. Loops are not simulated.
Commands, options and errors are those of the real tools. A line that starts with "simulator:" is about this site.`;

const HELP_DETAIL = {
  chmod: 'chmod MODE FILE\n  Octal: 640 = owner read+write, group read, others nothing.\n  Symbolic: u+x adds execute for the owner, go-w removes write from group and others.',
  systemctl: 'systemctl status|start|stop|restart|enable|disable UNIT\n  start runs it now. enable starts it at boot. enable --now does both.',
  grep: 'grep [-i] [-v] [-n] [-c] [-r] [-E] [-o] [-A N] [-B N] PATTERN [FILE...]',
  find: 'find PATH [-name GLOB] [-type f|d] [-size +100M] [-user NAME] [-perm MODE] [-delete] [-exec CMD {} \\;]',
};
export { lines };
