// Images with cached layers, multi-stage builds, containers, networks, volumes and Compose.
import * as yaml from '../../vendor/js-yaml.mjs';
import { getopt, splitArgs } from './shell.js';
import { absent, noCommand } from './guard.js';
import { CmdError, globToRe, resolvePath } from './vfs.js';
import { hash, table, human, COMMANDS } from './util.js';
import { HUB, NGINX_ROOT, builtin, evalApp } from './apps.js';

const fail = (m, code = 1, before = '') => { if (before) m = `${before}\n${m}`; const e = new CmdError(m, code); e.raw = true; throw e; };
const NAMES = ['brave_hopper', 'calm_turing', 'eager_lovelace', 'keen_ritchie', 'nifty_noether', 'quiet_curie', 'swift_dijkstra', 'wise_knuth'];
const fullRef = (s) => (/:[^/]+$/.test(s) ? s : `${s}:latest`);

const findImage = (w, ref) => w.docker.images.find((i) => i.ref === fullRef(ref) || (ref.length >= 4 && i.id.startsWith(ref)));

const RUN_HELP = "\n\nRun 'docker run --help' for more information";
// from is what docker run already printed before it started the download.
function pull(w, ref, from = '') {
  const r = fullRef(ref);
  const remote = w.docker.registry[r];
  if (remote) { const i = { ...structuredClone(remote), ref: r }; w.docker.images = w.docker.images.filter((x) => x.ref !== r); w.docker.images.push(i); return i; }
  const hub = HUB[r];
  if (!hub) fail(`${from ? 'docker: ' : ''}Error response from daemon: ${Object.keys(HUB).some((k) => k.split(':')[0] === r.replace(/:[^/:]*$/, '')) ? `manifest for ${r} not found: manifest unknown: manifest unknown` : `pull access denied for ${r.replace(/:[^/:]*$/, '')}, repository does not exist or may require 'docker login': denied: requested access to the resource is denied`}${from ? RUN_HELP : ''}`, from ? 125 : 1, from);
  const b = hub.app && builtin(hub.app);
  const img = { ref: r, id: hash('hub' + r).slice(0, 12), size: hub.size, app: hub.app, files: { ...(b?.files ?? {}) }, config: { ...(hub.entrypoint ? { entrypoint: hub.entrypoint, cmd: ['--help'] } : { cmd: b?.cmd ?? ['sh'] }), env: {}, workdir: '/', user: '', expose: b ? [b.port] : [] }, history: [{ by: `base ${r}`, size: hub.size }] };
  w.docker.images.push(img);
  return img;
}

const need = (w, ref, notes) => findImage(w, ref) ?? (notes?.push(`Unable to find image '${fullRef(ref)}' locally\nPulling from library/${ref.split(':')[0]}\nStatus: Downloaded newer image for ${fullRef(ref)}`), pull(w, ref, notes && `Unable to find image '${fullRef(ref)}' locally`));

function con(w, name) {
  return w.docker.containers.find((c) => c.name === name || (name?.length >= 3 && c.id.startsWith(name))) ?? fail(`Error response from daemon: No such container: ${name}`);
}

// ---- build ------------------------------------------------------------------------------------

// Says whether .dockerignore leaves a path out. A pattern counts from the top of the folder, ** means any depth, and the last match wins.
export function dockerignore(text) {
  const rules = text.split('\n').map((l) => l.trim()).filter((l) => l && l[0] !== '#').map((l) => {
    const segs = l.replace(/^!/, '').split('/').filter((s) => s && s !== '.');
    return { keep: l[0] === '!', re: new RegExp(`^${segs.map((s) => (s === '**' ? '(?:[^/]+/)*' : `${globToRe(s).source.slice(1, -1)}/`)).join('')}`) };
  });
  return (path) => rules.reduce((out, r) => (r.re.test(`${path}/`) ? !r.keep : out), false);
}

function context(w, dir, dockerfile) {
  const skip = dockerignore(w.fs.get(dir + '/.dockerignore')?.c ?? '');
  const out = {};
  for (const p of w.fs.walk(dir)) {
    const n = w.fs.get(p);
    if (n.t !== 'f') continue;
    const rel = p.slice(dir.length + 1);
    if (rel === dockerfile || skip(rel)) continue;
    out[rel] = { c: n.c, s: n.s ?? n.c.length };
  }
  return out;
}

export function parseDockerfile(text) {
  const out = [];
  let buf = '';
  let start = 0;
  text.split('\n').forEach((raw, i) => {
    const l = raw.trim();
    if (!buf && (!l || l[0] === '#')) return;
    if (!buf) start = i + 1;
    if (l.endsWith('\\')) { buf += l.slice(0, -1) + ' '; return; }
    buf += l;
    const m = /^(\w+)\s+([\s\S]+)$/.exec(buf);
    if (!m) fail(`ERROR: failed to parse Dockerfile: line ${start}: ${buf}`);
    out.push({ op: m[1].toUpperCase(), arg: m[2].trim(), line: start });
    buf = '';
  });
  return out;
}

const execForm = (a) => { if (a[0] === '[') { try { return JSON.parse(a); } catch { fail(`ERROR: invalid JSON array in Dockerfile: ${a}`); } } return ['sh', '-c', a]; };
const sizeOf = (o) => Object.values(o).reduce((n, f) => n + (f.s ?? f.c?.length ?? 0), 0);

export function build(w, { dir, file = 'Dockerfile', tag, args = {}, noCache, target }) {
  const src = w.fs.get(resolvePath(file, dir));
  if (!src) fail(`ERROR: failed to build: failed to solve: failed to read dockerfile: open ${file}: no such file or directory`);
  const ins = parseDockerfile(src.c);
  if (ins.find((i) => i.op !== 'ARG')?.op !== 'FROM') fail('ERROR: failed to solve: no build stage in current context. The first instruction must be FROM.');
  const ctx = context(w, dir, file);
  const stages = {};
  const out = [`[internal] load build context: ${human(sizeOf(ctx))}B`];
  let st = null;
  let n = 0;
  let cached = 0;
  const total = ins.filter((i) => ['FROM', 'RUN', 'COPY', 'ADD', 'WORKDIR'].includes(i.op)).length;
  const files = (o) => Object.fromEntries(Object.entries(o).map(([p, f]) => [p, typeof f === 'string' ? { c: f, s: f.length } : f]));
  const step = (text, key, apply) => {
    st.key = hash(st.key + key);
    const hit = w.docker.cache[st.key];
    n++;
    if (hit && !noCache && st.cacheOk) { cached++; st.files = structuredClone(hit.files); st.extra = hit.extra; st.history.push({ by: text, size: hit.size }); out.push(`[${n}/${total}] CACHED ${text}`); return; }
    st.cacheOk = false;
    const before = sizeOf(st.files) + st.extra;
    apply();
    const size = Math.max(0, sizeOf(st.files) + st.extra - before);
    w.docker.cache[st.key] = { files: structuredClone(st.files), extra: st.extra, size };
    st.history.push({ by: text, size });
    out.push(`[${n}/${total}] ${text}`);
  };
  const err = (i, m, code) => { const e = new CmdError(`ERROR: failed to solve: ${m}\n  at Dockerfile:${i.line}  ${i.op} ${i.arg}`, code ?? 1); e.raw = true; e.out = out.join('\n'); throw e; };
  for (const i of ins) {
    const arg = i.arg.replace(/\$\{?(\w+)\}?/g, (m, k) => args[k] ?? st?.config.env[k] ?? st?.args[k] ?? m);
    if (i.op === 'FROM') {
      const m = /^(\S+)(?:\s+[Aa][Ss]\s+(\S+))?$/.exec(arg) ?? err(i, 'FROM takes an image and an optional AS name');
      const parent = stages[m[1]];
      if (!parent && !findImage(w, m[1]) && !HUB[fullRef(m[1])] && !w.docker.registry[fullRef(m[1])]) err(i, `${fullRef(m[1])}: not found`);
      const im = parent ? null : findImage(w, m[1]) ?? { ...pull(w, m[1]) };
      if (st && target && st.name === target) break;
      st = parent ? { ...structuredClone(parent), name: m[2] } : { name: m[2], base: fullRef(m[1]), baseSize: im.size, app: im.app, files: files(im.files), extra: 0, key: hash(im.id), history: [...im.history], config: structuredClone(im.config), args: {} };
      st.cacheOk = true;
      if (m[2]) stages[m[2]] = st;
      stages[Object.keys(stages).length + ':'] = st;
      n++;
      out.push(`[${n}/${total}] FROM ${arg}`);
    } else if (i.op === 'ARG') { const [k, v] = arg.split('='); if (st) st.args[k] = args[k] ?? v ?? ''; }
    else if (i.op === 'ENV') { if (arg.includes('=')) for (const kv of splitArgs(arg)) { const e = kv.indexOf('='); st.config.env[kv.slice(0, e)] = kv.slice(e + 1); } else { const [k, ...v] = arg.split(/\s+/); st.config.env[k] = v.join(' '); } st.key = hash(st.key + arg); }
    else if (i.op === 'WORKDIR') step(`WORKDIR ${arg}`, arg, () => { st.config.workdir = resolvePath(arg, st.config.workdir); }), (st.config.workdir = resolvePath(arg, st.config.workdir));
    else if (i.op === 'USER') st.config.user = arg;
    else if (i.op === 'EXPOSE') st.config.expose = arg.split(/\s+/).map((x) => parseInt(x, 10));
    else if (i.op === 'CMD') st.config.cmd = execForm(arg);
    else if (i.op === 'ENTRYPOINT') st.config.entrypoint = execForm(arg);
    else if (i.op === 'HEALTHCHECK') st.config.health = arg;
    else if (i.op === 'LABEL' || i.op === 'VOLUME' || i.op === 'STOPSIGNAL' || i.op === 'SHELL') st.config[i.op.toLowerCase()] = arg;
    else if (i.op === 'COPY' || i.op === 'ADD') {
      const { f, _ } = getopt(splitArgs(arg));
      const dstRaw = _.pop();
      const srcStage = f.from ? stages[f.from] ?? stages[f.from + ':'] ?? err(i, `stage "${f.from}" not found`) : null;
      const pool = srcStage ? srcStage.files : ctx;
      const add = {};
      for (const s of _) {
        const p = srcStage ? resolvePath(s) : s.replace(/^\.?\//, '').replace(/\/$/, '');
        const all = p === '' || p === '.' || p === '/';
        const re = globToRe(p);
        const hits = Object.keys(pool).filter((k) => all || k === p || k.startsWith(p + '/') || (/[*?]/.test(p) && re.test(k)));
        if (!hits.length) err(i, `failed to compute cache key: "/${p.replace(/^\//, '')}": not found`);
        const dst = resolvePath(dstRaw, st.config.workdir);
        const isFile = hits.length === 1 && hits[0] === p;
        for (const h of hits) {
          const rest = all ? h : h === p || /[*?]/.test(p) ? h.split('/').pop() : h.slice(p.length + 1);
          add[isFile && !dstRaw.endsWith('/') && dstRaw !== '.' && !Object.keys(st.files).some((k) => k.startsWith(dst + '/')) && dst !== st.config.workdir ? dst : resolvePath(rest, dst)] = pool[h];
        }
      }
      step(`${i.op} ${arg}`, arg + JSON.stringify(add), () => Object.assign(st.files, structuredClone(add)));
    } else if (i.op === 'RUN') step(`RUN ${arg}`, arg, () => runBuildStep(w, st, arg[0] === '[' ? execForm(arg).join(' ').replace(/^(\/bin\/)?sh -c /, '') : arg, (m, c) => err(i, `process "${arg[0] === '[' ? execForm(arg).join(' ') : `/bin/sh -c ${arg}`}" did not complete successfully: exit code: ${c}\n  > ${m}`, c)));
    else err(i, `unknown instruction: ${i.op}`);
  }
  const img = { ref: tag ? fullRef(tag) : '<none>:<none>', id: hash(st.key + JSON.stringify(st.config)).slice(0, 12), size: st.baseSize + st.extra + sizeOf(st.files), app: st.app, base: st.base, files: st.files, config: st.config, history: st.history, built: true };
  if (tag) for (const x of w.docker.images) if (x.ref === img.ref && x.id !== img.id) x.ref = '<none>:<none>';
  w.docker.images = w.docker.images.filter((x) => x.ref !== img.ref || x.ref === '<none>:<none>');
  w.docker.images.push(img);
  w.docker.lastBuild = { cached, steps: total, id: img.id };
  out.push(`exporting to image\nwriting image sha256:${img.id}`);
  if (tag) out.push(`naming to ${img.ref}`);
  return { img, out: out.join('\n') + '\n' };
}

const FILE_TOOLS = new Set(['mkdir', 'touch', 'cp', 'mv', 'echo', 'printf', 'sed', 'chmod', 'chown', 'cat', 'ls', 'test']);
function runBuildStep(w, st, cmd, die) {
  const wd = st.config.workdir;
  const at = (p) => resolvePath(p, wd);
  for (const part of cmd.split(/&&|;/).map((s) => s.trim()).filter(Boolean)) {
    const a = splitArgs(part);
    if (a[0] === 'npm') {
      if (!st.files[at('package.json')]) die("npm error enoent Could not read package.json: Error: ENOENT: no such file or directory, open 'package.json'", 254);
      if (a[1] === 'ci' && !st.files[at('package-lock.json')]) die('npm error The `npm ci` command can only install with an existing package-lock.json', 1);
      if (['ci', 'install', 'i'].includes(a[1])) { const prod = part.includes('--omit=dev') || part.includes('--production') || st.config.env.NODE_ENV === 'production'; st.files[at('node_modules/.package-lock.json')] = { c: prod ? 'production' : 'all', s: prod ? 24e6 : 186e6 }; }
      if (a[1] === 'prune') st.files[at('node_modules/.package-lock.json')] = { c: 'production', s: 24e6 };
      if (a[1] === 'run' && a[2] === 'build') {
        const nm = st.files[at('node_modules/.package-lock.json')];
        if (!nm) die('sh: vite: not found', 127);
        if (nm.c === 'production') die('sh: vite: not found (it is a devDependency and was omitted)', 127);
        const html = st.files[at('index.html')] ?? st.files[at('src/index.html')] ?? die('error: could not find an entry file: index.html', 1);
        st.files[at('dist/index.html')] = { c: html.c, s: html.c.length };
        st.files[at('dist/assets/app.js')] = { c: '/* bundled */', s: 214e3 };
      }
    } else if (a[0] === 'apk') st.extra += a[1] === 'add' ? 9e6 * Math.max(1, a.slice(2).filter((x) => x[0] !== '-').length) + (a.includes('--no-cache') ? 0 : 6e6) : 0;
    else if (a[0] === 'apt-get') st.extra += a[1] === 'update' ? 42e6 : a[1] === 'install' ? 55e6 : 0;
    else if (a[0] === 'rm') { const t = a[a.length - 1]; if (t.startsWith('/var/lib/apt')) st.extra = Math.max(0, st.extra - 42e6); for (const k of Object.keys(st.files)) if (k.startsWith(at(t))) delete st.files[k]; }
    else if (a[0] === 'pip') { const r = a.indexOf('-r'); if (r > 0 && !st.files[at(a[r + 1])]) die(`ERROR: Could not open requirements file: [Errno 2] No such file or directory: '${a[r + 1]}'`, 1); st.extra += part.includes('--no-cache-dir') ? 38e6 : 61e6; }
    else if (a[0] === 'adduser' || a[0] === 'useradd') st.users = [...(st.users ?? []), a[a.length - 1]];
    else if (FILE_TOOLS.has(a[0])) {
      const child = w.child({ [wd]: null, ...Object.fromEntries(Object.entries(st.files).map(([p, f]) => [p, { ...f }])) }, { user: 'root', host: 'build', cwd: wd, env: { PATH: '/usr/bin:/bin', HOME: '/root', ...st.config.env } });
      const r = child.runScript(part);
      if (r.code) die(r.err.trim().replace(/^bash: /, '/bin/sh: '), r.code);
      for (const p of Object.keys(st.files)) if (!child.fs.exists(p)) delete st.files[p];
      for (const [p, n] of Object.entries(child.fs.nodes)) if (n.t === 'f' && !/^\/(etc|proc|dev)\//.test(p) && (st.files[p]?.c !== n.c)) st.files[p] = { c: n.c, s: n.s ?? n.c.length };
    } else if (/^[a-z][\w.-]*$/.test(a[0]) && !Object.hasOwn(COMMANDS, a[0])) { const no = noCommand(a[0], '/bin/sh'); if (no.err.startsWith('/bin/sh')) die(no.err.trim(), 127); }
  }
}

// ---- containers -------------------------------------------------------------------------------

function mounted(w, c) {
  const f = {};
  for (const [p, v] of Object.entries(c.files)) if (!c.mounts.some((m) => p.startsWith(m.dst + '/') || p === m.dst)) f[p] = v;
  for (const m of c.mounts) {
    if (m.type === 'volume') for (const [p, v] of Object.entries(w.docker.volumes[m.src]?.files ?? {})) f[m.dst + p] = v;
    else for (const p of w.fs.walk(m.src)) { const n = w.fs.get(p); if (n?.t === 'f') f[m.dst + p.slice(m.src.length)] = n.c; }
  }
  return f;
}

const shareNet = (a, b) => a.nets.some((n) => b.nets.includes(n) && n !== 'none');
function lookup(w, c, host) {
  if (host === 'localhost' || host === '127.0.0.1') return c;
  return w.docker.containers.find((x) => x.status === 'running' && shareNet(c, x) && [x.name, ...(x.aliases ?? [])].includes(host) && x.nets.some((n) => c.nets.includes(n) && n !== 'bridge'));
}

function start(w, c) {
  const r = evalApp({ app: c.app, files: mounted(w, c), cmd: c.cmd, env: c.env, workdir: c.workdir, reach: (h, p) => { const t = lookup(w, c, h); return !!t && t !== c && t.appPort === p; } });
  c.logs.push(...r.logs);
  if (r.ok) Object.assign(c, { status: 'running', code: null, appPort: r.port, loopback: r.loopback, body: r.body });
  else { Object.assign(c, { status: 'exited', code: r.code, appPort: null }); if (c.restart && c.restart !== 'no' && r.code) c.restarts = (c.restarts ?? 0) + 1; }
  return r;
}

// The entrypoint always runs. What follows the image name only replaces CMD.
function fullCommand(img, o) {
  const start = o.entrypoint ? [o.entrypoint] : img.config.entrypoint ?? [];
  if (start[0] === 'sh' && start[1] === '-c') return start;
  return [...start, ...(o.cmd?.length ? o.cmd : o.entrypoint ? [] : img.config.cmd ?? [])];
}

export function createContainer(w, img, o) {
  const id = w.id(o.name ?? img.ref, 12);
  const c = { id, name: o.name ?? NAMES[w.docker.containers.length % NAMES.length], image: img.ref, imageId: img.id, app: img.app, files: Object.fromEntries(Object.entries(img.files).map(([k, v]) => [k, typeof v === 'string' ? v : v.c])), env: { ...img.config.env, ...o.env }, cmd: fullCommand(img, o), workdir: o.workdir ?? img.config.workdir, user: o.user ?? img.config.user, ports: o.ports ?? [], mounts: o.mounts ?? [], nets: o.nets ?? ['bridge'], aliases: o.aliases, restart: o.restart, mem: o.mem, cpus: o.cpus, readonly: o.readonly, project: o.project, service: o.service, logs: [], status: 'created', code: null };
  if (w.docker.containers.some((x) => x.name === c.name)) fail(`docker: Error response from daemon: Conflict. The container name "/${c.name}" is already in use by container "${w.docker.containers.find((x) => x.name === c.name).id}". You have to remove (or rename) that container to be able to reuse that name.${RUN_HELP}`, 125);
  for (const p of c.ports) {
    const other = w.docker.containers.find((x) => x.status === 'running' && x.ports.some((q) => q.h === p.h));
    if (other) fail(`docker: Error response from daemon: failed to set up container networking: driver failed programming external connectivity on endpoint ${c.name} (${id}): Bind for 0.0.0.0:${p.h} failed: port is already allocated${RUN_HELP}`, 125);
  }
  for (const n of c.nets) if (!w.docker.networks[n]) fail(`docker: Error response from daemon: failed to set up container networking: network ${n} not found${RUN_HELP}`, 125);
  for (const m of c.mounts) if (m.type === 'volume') {
    if (!w.docker.volumes[m.src]) w.docker.volumes[m.src] = { files: Object.fromEntries(Object.entries(c.files).filter(([p]) => p.startsWith(m.dst + '/')).map(([p, v]) => [p.slice(m.dst.length), v])) };
  }
  w.docker.containers.push(c);
  return c;
}

export function execIn(w, c, argv, { workdir = c.workdir, env = {} } = {}) {
  if (c.status !== 'running') fail(`Error response from daemon: container ${c.id} is not running`);
  const child = w.child({}, { user: c.user || 'root', host: c.id, cwd: workdir, env: { PATH: '/usr/bin:/bin', HOSTNAME: c.id, HOME: '/root', ...c.env, ...env } });
  child.fs.user = child.user;
  child.fs.seed({ [c.workdir]: null, [workdir]: null, ...Object.fromEntries(c.mounts.map((m) => [m.dst, null])), ...mounted(w, c) }, child.user);
  child.origin = { kind: 'container', id: c.id };
  child.procs = [{ pid: 7, user: child.user, cpu: 0.2, mem: 1, cmd: c.cmd.join(' '), port: c.appPort }];
  child.noSudo = true;
  const interactive = /^(sh|bash|\/bin\/sh|\/bin\/bash)$/.test(argv[0]) && argv.length === 1;
  if (interactive) return { interactive: true };
  if (argv[0]?.startsWith('/bin/')) argv[0] = argv[0].slice(5);
  const r = w.keepPlace(child, (x) => x.runArgv(argv));
  const skip = new Set(['/etc/hostname', '/etc/os-release']);
  const after = {};
  for (const p of child.fs.walk('/')) if (child.fs.get(p).t === 'f' && !skip.has(p)) after[p] = child.fs.get(p).c;
  c.files = Object.fromEntries(Object.entries(after).filter(([p]) => !c.mounts.some((m) => p.startsWith(m.dst + '/'))));
  for (const m of c.mounts.filter((x) => !x.ro)) {
    const inside = Object.entries(after).filter(([p]) => p.startsWith(m.dst + '/')).map(([p, v]) => [p.slice(m.dst.length), v]);
    if (m.type === 'volume') w.docker.volumes[m.src].files = Object.fromEntries(inside);
    else for (const [p, v] of inside) if (w.fs.get(m.src + p)?.c !== v) w.fs.seed({ [m.src + p]: v });
  }
  return r;
}

export function dockerHttp(w, req, origin) {
  const local = req.host === 'localhost' || req.host === '127.0.0.1' || req.host === w.host;
  let c;
  let port = req.port;
  if (origin.kind === 'container') {
    const self = w.docker.containers.find((x) => x.id === origin.id);
    c = lookup(w, self, req.host);
    if (!c) return { err: `Could not resolve host: ${req.host}`, exit: 6 };
    if (c.appPort !== port || (c.loopback && c !== self)) return { err: `Failed to connect to ${req.host} port ${port} after 0 ms: Connection refused`, exit: 7 };
  } else {
    if (!local || origin.kind) return null;
    c = w.docker.containers.find((x) => x.status === 'running' && x.ports.some((p) => p.h === req.port));
    if (!c) return null;
    port = c.ports.find((p) => p.h === req.port).c;
    if (c.appPort !== port || c.loopback) return { err: 'Recv failure: Connection reset by peer', exit: 56 };
  }
  if (c.app === 'nginx') { const f = mounted(w, c)[NGINX_ROOT + (req.path === '/' ? '/index.html' : req.path)]; return f == null ? { code: 404, body: '<h1>404 Not Found</h1>\n' } : { code: 200, body: f }; }
  if (c.app) return { err: 'Received HTTP/0.9 when not allowed', exit: 1 };
  return { code: 200, body: req.path.startsWith('/health') ? 'ok\n' : c.body };
}

const parsePort = (s) => { if (typeof s === 'object' && s) s = `${s.published}:${s.target}`; const m = /^(?:[\d.]+:)?(\d+):(\d+)(?:\/tcp)?$/.exec(String(s)) ?? fail(`docker: invalid containerPort: ${s}${RUN_HELP}`, 125); return { h: Number(m[1]), c: Number(m[2]) }; };
// --mount type=volume,source=data,target=/data and the long form in a Compose file.
function longMount(w, m, base) {
  const type = m.type ?? 'volume';
  const src = m.source ?? m.src;
  const dst = m.target ?? m.destination ?? m.dst ?? fail(`docker: Error response from daemon: invalid mount config for type "${type}": field Target must not be empty${RUN_HELP}`, 125);
  const ro = [m.read_only, m.readonly, m.ro].some((x) => x === true || x === 'true' || x === '1');
  if (type === 'tmpfs') return { type: 'volume', src: w.id('anon', 16), dst };
  if (type === 'volume') return { type, src: src ?? w.id('anon', 16), dst, ro };
  if (type !== 'bind') fail(`docker: Error response from daemon: mount type unknown${RUN_HELP}`, 125);
  const from = resolvePath(String(src ?? '').replace(/^~/, w.env.HOME), base);
  if (!src) fail(`docker: Error response from daemon: invalid mount config for type "bind": field Source must not be empty${RUN_HELP}`, 125);
  if (!w.fs.exists(from)) fail(`docker: Error response from daemon: invalid mount config for type "bind": bind source path does not exist: ${from}${RUN_HELP}`, 125);
  return { type, src: from, dst, ro };
}
const mountFlag = (w, s) => longMount(w, Object.fromEntries(s.split(',').map((x) => { const i = x.indexOf('='); return i < 0 ? [x, true] : [x.slice(0, i), x.slice(i + 1)]; })), w.cwd);
function parseMount(w, s, base = w.cwd) {
  if (typeof s === 'object' && s) return longMount(w, s, base);
  s = String(s);
  const [src, dst, mode] = s.split(':');
  if (!dst) return { type: 'volume', src: w.id('anon', 16), dst: src };
  if (/^[./~]/.test(src)) return { type: 'bind', src: resolvePath(src.replace(/^~/, w.env.HOME), base), dst, ro: mode === 'ro' };
  return { type: 'volume', src, dst, ro: mode === 'ro' };
}
const bytes = (s) => (s ? parseFloat(s) * ({ k: 1e3, m: 1e6, g: 1e9 }[/[kmg]/i.exec(s)?.[0].toLowerCase()] ?? 1) : null);

function removeContainer(w, c, force) {
  if (c.status === 'running' && !force) fail(`Error response from daemon: cannot remove container "${c.name}": container is running: stop the container before removing or force remove`);
  w.docker.containers = w.docker.containers.filter((x) => x !== c);
}

// docker ps --format '{{.Names}}: {{.Status}}', with or without the word table in front.
function printFormat(format, rows) {
  if (format === 'json') return rows.map((r) => JSON.stringify(r)).join('\n');
  const wide = /^table\s+/.test(format);
  const t = format.replace(/^table\s+/, '').replaceAll('\\t', '\t');
  const fill = (r) => t.replace(/\{\{\s*\.(\w+)\s*\}\}/g, (m, k) => (k in r ? r[k] : fail(`failed to execute template: template: :1:2: executing "" at <.${k}>: can't evaluate field ${k} in type *formatter.ContainerContext`)));
  if (!wide) return rows.map(fill).join('\n');
  const head = t.replace(/\{\{\s*\.(\w+)\s*\}\}/g, (m, k) => (k === 'ID' ? 'CONTAINER ID' : k.toUpperCase()));
  return table([head, ...rows.map(fill)].map((x) => x.split('\t')));
}

const sub = {
  pull: ({ w, args }) => { const i = pull(w, args.filter((a) => a[0] !== '-')[0]); return `${args[0]}: Pulling from ${args[0].split(':')[0]}\nDigest: sha256:${i.id}\nStatus: Downloaded newer image for ${i.ref}`; },
  images: ({ w, args }) => (args.includes('-q') ? w.docker.images.map((i) => i.id).join('\n') : table([['REPOSITORY', 'TAG', 'IMAGE ID', 'SIZE'], ...w.docker.images.map((i) => { const k = i.ref.lastIndexOf(':'); return [i.ref.slice(0, k), i.ref.slice(k + 1), i.id, human(i.size) + 'B']; })])),
  build: ({ w, args }) => {
    const { f, all, _ } = getopt(args, 't tag f file build-arg target platform');
    const { img, out } = build(w, { dir: w.path(_[0]), file: f.f ?? f.file, tag: f.t ?? f.tag, noCache: f['no-cache'], target: f.target, args: Object.fromEntries((all['build-arg'] ?? []).map((x) => x.split('='))) });
    for (const t of [...(all.t ?? []), ...(all.tag ?? [])].slice(1)) w.docker.images.push({ ...structuredClone(img), ref: fullRef(t) });
    return out;
  },
  run: (c) => runContainer(c),
  create: (c) => runContainer(c, true),
  start: ({ w, args }) => getopt(args, 'detach-keys')._.map((n) => { const c = con(w, n); if (c.status !== 'running') start(w, c); return n; }).join('\n'),
  ps: ({ w, args }) => {
    const { f, all } = getopt(args, 'f filter format n last');
    const wants = [...(all.f ?? []), ...(all.filter ?? [])].map((x) => x.split('='));
    const by = { name: (c, v) => c.name.includes(v), status: (c, v) => c.status === v, ancestor: (c, v) => c.image === fullRef(v), id: (c, v) => c.id.startsWith(v), network: (c, v) => c.nets.includes(v), volume: (c, v) => c.mounts.some((m) => m.src === v || m.dst === v), exited: (c, v) => c.status === 'exited' && String(c.code) === v };
    for (const [k] of wants) if (!by[k]) fail(/^(label|health|before|since|publish|expose|is-task|isolation)$/.test(k) ? absent(`docker ps --filter ${k}=`) : `invalid filter '${k}'`);
    const l = w.docker.containers.filter((c) => (f.a || f.all || wants.some(([k]) => k === 'status' || k === 'exited') || c.status === 'running') && wants.every(([k, v]) => by[k](c, v)));
    if (f.format) return printFormat(f.format, l.map((c) => ({ ID: c.id, Names: c.name, Image: c.image, Status: c.status === 'running' ? 'Up 1 minute' : c.status === 'created' ? 'Created' : `Exited (${c.code})`, State: c.status, Command: `"${c.cmd.join(' ')}"`, Ports: c.ports.map((p) => `0.0.0.0:${p.h}->${p.c}/tcp`).join(', '), Networks: c.nets.join(',') })));
    if (f.q || f.quiet) return l.map((c) => c.id).join('\n');
    return table([['CONTAINER ID', 'IMAGE', 'STATUS', 'PORTS', 'NAMES'], ...l.map((c) => [c.id, c.image, c.status === 'running' ? 'Up 1 minute' : c.status === 'created' ? 'Created' : `Exited (${c.code})`, c.ports.map((p) => `0.0.0.0:${p.h}->${p.c}/tcp`).join(', ') || (c.appPort ? `${c.appPort}/tcp` : ''), c.name])]);
  },
  logs: ({ w, args }) => { const { f, _ } = getopt(args, 'n tail since'); return con(w, _[0]).logs.slice(-(Number(f.n ?? f.tail) || 1000)).join('\n'); },
  stop: ({ w, args }) => getopt(args, 't time timeout s signal')._.map((n) => { const c = con(w, n); if (c.status === 'running') { c.status = 'exited'; c.code = 0; c.appPort = null; } return n; }).join('\n'),
  kill: ({ w, args }) => getopt(args, 's signal')._.map((n) => { const c = con(w, n); if (c.status !== 'running') fail(`Error response from daemon: cannot kill container: ${n}: container ${c.id} is not running`); c.status = 'exited'; c.code = 137; c.appPort = null; return n; }).join('\n'),
  restart: ({ w, args }) => getopt(args, 't time timeout s signal')._.map((n) => { start(w, con(w, n)); return n; }).join('\n'),
  rm: ({ w, args }) => { const { f, _ } = getopt(args); return _.map((n) => { removeContainer(w, con(w, n), f.f || f.force); return n; }).join('\n'); },
  rmi: ({ w, args }) => args.filter((a) => a[0] !== '-').map((n) => { const i = findImage(w, n) ?? fail(`Error response from daemon: No such image: ${n}`); const u = w.docker.containers.find((c) => c.imageId === i.id); if (u && !args.includes('-f')) fail(`Error response from daemon: conflict: unable to delete ${n} (${u.status === 'running' ? 'cannot be forced' : 'must be forced'}) - ${u.status === 'running' ? 'container' : 'image is being used by stopped container'} ${u.id}${u.status === 'running' ? ' is using its referenced image' : ''}`); w.docker.images = w.docker.images.filter((x) => x !== i); return `Untagged: ${i.ref}\nDeleted: sha256:${i.id}`; }).join('\n'),
  exec: ({ w, args }) => {
    let i = 0;
    while (args[i]?.[0] === '-') i += /^-[a-zA-Z]*[uwe]$|^--(user|workdir|env|env-file|detach-keys)$/.test(args[i]) ? 2 : 1;
    const { f, all } = getopt(args.slice(0, i), 'u user w workdir e env env-file detach-keys');
    const user = f.u ?? f.user;
    const c = con(w, args[i]);
    const saved = c.user;
    if (user) c.user = user;
    try {
      const r = execIn(w, c, args.slice(i + 1), { workdir: f.w ?? f.workdir, env: Object.fromEntries([...(all.e ?? []), ...(all.env ?? [])].map((x) => { const at = x.indexOf('='); return at < 0 ? [x, w.env[x] ?? ''] : [x.slice(0, at), x.slice(at + 1)]; })) });
      if (r.interactive) { w.nest = { argv: ['docker', 'exec', c.name], label: c.name }; return `You are now inside ${c.name}. Type exit to leave.`; }
      return r;
    } finally { c.user = saved; }
  },
  inspect: ({ w, args }) => {
    const { f, _ } = getopt(args, 'f format');
    const c = w.docker.containers.find((x) => x.name === _[0] || x.id.startsWith(_[0]));
    const i = !c && (findImage(w, _[0]) ?? (w.docker.networks[_[0]] ? null : fail(`[]\nerror: no such object: ${_[0]}`)));
    if (!c && !i) return sub.network({ w, args: ['inspect', _[0]] });
    const o = c ? { Id: c.id, Name: '/' + c.name, State: { Status: c.status, ExitCode: c.code ?? 0, OOMKilled: false }, RestartCount: c.restarts ?? 0, Config: { Image: c.image, User: c.user, Env: Object.entries(c.env).map(([k, v]) => `${k}=${v}`), Cmd: c.cmd, WorkingDir: c.workdir }, HostConfig: { Memory: c.mem ?? 0, RestartPolicy: { Name: c.restart ?? 'no' }, ReadonlyRootfs: !!c.readonly }, Mounts: c.mounts.map((m) => ({ Type: m.type, Source: m.src, Destination: m.dst, RW: !m.ro })), NetworkSettings: { Networks: Object.fromEntries(c.nets.map((n) => [n, {}])), Ports: Object.fromEntries(c.ports.map((p) => [`${p.c}/tcp`, [{ HostPort: String(p.h) }]])) } }
      : { Id: i.id, RepoTags: [i.ref], Size: Math.round(i.size), Config: { User: i.config.user, Env: Object.entries(i.config.env).map(([k, v]) => `${k}=${v}`), Cmd: i.config.cmd, WorkingDir: i.config.workdir, ExposedPorts: i.config.expose } };
    const fmt = f.f ?? f.format;
    if (fmt) return String(fmt).replace(/\{\{\s*(?:json )?\.([\w.]*)\s*\}\}/g, (m, p) => { const v = p.split('.').filter(Boolean).reduce((a, k) => a?.[k], o); return typeof v === 'object' ? JSON.stringify(v) : String(v ?? '<no value>'); });
    return JSON.stringify([o], null, 2);
  },
  history: ({ w, args }) => table([['CREATED BY', 'SIZE'], ...(findImage(w, args.filter((a) => a[0] !== '-')[0]) ?? fail(`Error response from daemon: No such image: ${fullRef(args.filter((a) => a[0] !== '-')[0])}`)).history.slice().reverse().map((h) => [h.by.slice(0, 70), human(h.size) + 'B'])]),
  tag: ({ w, args }) => { const i = findImage(w, args[0]) ?? fail(`Error response from daemon: No such image: ${args[0]}`); w.docker.images = w.docker.images.filter((x) => x.ref !== fullRef(args[1])); w.docker.images.push({ ...structuredClone(i), ref: fullRef(args[1]) }); return ''; },
  login: ({ w, args, stdin }) => { const { f, _ } = getopt(args, 'u p username password'); const pw = f.p ?? f.password ?? (f['password-stdin'] ? stdin?.trim() : null); if (!pw) fail('Error: Password required'); w.docker.auth = _[0] ?? 'docker.io'; return { out: 'Login Succeeded', err: f.p ? 'WARNING! Using --password via the CLI is insecure. Use --password-stdin.' : '' }; },
  push: ({ w, args: given }) => { const args = given.filter((a) => a[0] !== '-'); const i = findImage(w, args[0]) ?? fail(`An image does not exist locally with the tag: ${args[0]}`); if (!w.docker.auth) fail('denied: requested access to the resource is denied'); (w.sharedRegistry ?? w.docker.registry)[i.ref] = structuredClone(i); return `The push refers to repository [${i.ref.split(':')[0]}]\n${i.ref.split(':').pop()}: digest: sha256:${i.id}`; },
  network: ({ w, args }) => {
    const [v, ...r] = args;
    const { _ } = getopt(r, 'd driver subnet');
    const N = w.docker.networks;
    if (v === 'ls') return table([['NAME', 'DRIVER'], ...Object.keys(N).map((n) => [n, ['host', 'none'].includes(n) ? n : 'bridge'])]);
    if (v === 'create') { if (N[_[0]]) fail(`Error response from daemon: network with name ${_[0]} already exists`); N[_[0]] = {}; return w.id(_[0], 12); }
    if (!N[_[0]]) fail(`Error response from daemon: network ${_[0]} not found`);
    if (v === 'connect') { const c = con(w, _[1]); c.nets = [...new Set([...c.nets, _[0]])]; return ''; }
    if (v === 'disconnect') { const c = con(w, _[1]); c.nets = c.nets.filter((n) => n !== _[0]); return ''; }
    if (v === 'inspect') return JSON.stringify([{ Name: _[0], Driver: 'bridge', Containers: w.docker.containers.filter((c) => c.status === 'running' && c.nets.includes(_[0])).map((c) => c.name) }], null, 2);
    if (v === 'rm') { if (w.docker.containers.some((c) => c.nets.includes(_[0]))) fail(`Error response from daemon: error while removing network: network ${_[0]} has active endpoints (${w.docker.containers.filter((c) => c.nets.includes(_[0])).map((c) => `name:"${c.name}" id:"${c.id}"`).join(', ')})`); delete N[_[0]]; return _[0]; }
    return fail(absent(`docker network ${v}`));
  },
  volume: ({ w, args }) => {
    const [v, n] = args;
    const V = w.docker.volumes;
    if (v === 'ls') return table([['DRIVER', 'VOLUME NAME'], ...Object.keys(V).map((k) => ['local', k])]);
    if (v === 'create') { V[n] ??= { files: {} }; return n; }
    if (v === 'inspect' && !V[n]) fail(`[]\nError response from daemon: get ${n}: no such volume`);
    if (v === 'inspect') return JSON.stringify([{ Name: n, Driver: 'local', Mountpoint: `/var/lib/docker/volumes/${n}/_data` }], null, 2);
    if (v === 'rm') { if (!V[n]) fail(`Error response from daemon: get ${n}: no such volume`); if (w.docker.containers.some((c) => c.mounts.some((m) => m.src === n))) fail(`Error response from daemon: remove ${n}: volume is in use - [${w.docker.containers.filter((c) => c.mounts.some((m) => m.src === n)).map((c) => c.id).join(', ')}]`); delete V[n]; return n; }
    return fail(absent(`docker volume ${v}`));
  },
  stats: ({ w }) => table([['NAME', 'CPU %', 'MEM USAGE / LIMIT'], ...w.docker.containers.filter((c) => c.status === 'running').map((c) => [c.name, '0.4%', `38MiB / ${c.mem ? human(c.mem) : '7.8G'}`])]),
  top: ({ w, args }) => { const c = con(w, args[0]); return table([['UID', 'PID', 'CMD'], [c.user || 'root', 1, c.cmd.join(' ')]]); },
  system: ({ w, args }) => {
    const dangling = w.docker.images.filter((i) => i.ref === '<none>:<none>');
    const stopped = w.docker.containers.filter((c) => c.status !== 'running');
    if (args[0] === 'df') return table([['TYPE', 'TOTAL', 'SIZE'], ['Images', w.docker.images.length, human(w.docker.images.reduce((a, i) => a + i.size, 0)) + 'B'], ['Containers', w.docker.containers.length, ''], ['Local Volumes', Object.keys(w.docker.volumes).length, '']]);
    if (args[0] === 'prune') { w.docker.images = w.docker.images.filter((i) => !dangling.includes(i)); w.docker.containers = w.docker.containers.filter((c) => !stopped.includes(c)); return `Removed ${stopped.length} container(s) and ${dangling.length} dangling image(s).`; }
    return fail(absent(`docker system ${args[0]}`));
  },
  container: ({ w, args }) => (args[0] === 'prune' ? pruneContainers(w) : sub[{ ls: 'ps' }[args[0]] ?? args[0]]?.({ w, args: args.slice(1) }) ?? fail(absent(`docker container ${args[0]}`))),
  image: ({ w, args }) => (args[0] === 'prune' ? pruneImages(w, args.includes('-a') || args.includes('--all') || args.includes('-af')) : sub[{ ls: 'images', rm: 'rmi' }[args[0]] ?? args[0]]?.({ w, args: args.slice(1) }) ?? fail(absent(`docker image ${args[0]}`))),
  compose: (c) => compose(c),
  version: () => 'Docker version 29.9.3 (simulated)',
};

function pruneContainers(w) {
  const gone = w.docker.containers.filter((c) => c.status !== 'running');
  w.docker.containers = w.docker.containers.filter((c) => !gone.includes(c));
  return `${gone.length ? `Deleted Containers:\n${gone.map((c) => c.id.padEnd(64, '0')).join('\n')}\n\n` : ''}Total reclaimed space: 0B`;
}
function pruneImages(w, all) {
  const gone = w.docker.images.filter((i) => (all || i.ref === '<none>:<none>') && !w.docker.containers.some((c) => c.imageId === i.id));
  w.docker.images = w.docker.images.filter((i) => !gone.includes(i));
  return `${gone.length ? `Deleted Images:\n${gone.map((i) => (i.ref === '<none>:<none>' ? `deleted: sha256:${i.id}` : `untagged: ${i.ref}`)).join('\n')}\n\n` : ''}Total reclaimed space: ${human(gone.reduce((n, i) => n + i.size, 0))}B`;
}

function runContainer({ w, args }, onlyCreate = false) {
  const split = splitRun(args);
  const { f, all } = getopt(split.opts, RUN_VALUED);
  const notes = [];
  const img = need(w, split.image, notes);
  const env = Object.fromEntries([...(all.e ?? []), ...(all.env ?? [])].map((x) => { const i = x.indexOf('='); return i < 0 ? [x, w.env[x] ?? ''] : [x.slice(0, i), x.slice(i + 1)]; }));
  if (f['env-file']) for (const l of w.fs.read(w.path(f['env-file'])).split('\n')) if (l.includes('=') && l[0] !== '#') env[l.slice(0, l.indexOf('='))] = l.slice(l.indexOf('=') + 1);
  const c = createContainer(w, img, { name: f.name, env, ports: [...(all.p ?? []), ...(all.publish ?? [])].map(parsePort), mounts: [...[...(all.v ?? []), ...(all.volume ?? [])].map((m) => parseMount(w, m)), ...(all.mount ?? []).map((m) => mountFlag(w, m))], workdir: f.w ?? f.workdir, entrypoint: f.entrypoint, nets: [f.network ?? f.net ?? 'bridge'], restart: f.restart, user: f.u ?? f.user, mem: bytes(f.m ?? f.memory), cpus: f.cpus, readonly: f['read-only'], cmd: split.cmd });
  const interactive = f.i || f.t || f.interactive || f.tty;
  if (onlyCreate) { c.status = 'created'; return { out: c.id.padEnd(64, '0'), err: notes.join('\n') }; }
  const main = c.cmd[0] === 'sh' && c.cmd[1] === '-c' && !split.cmd.length ? splitArgs(c.cmd[2] ?? '')[0] : c.cmd[0];
  const shell = interactive && c.cmd.length === 1 && /^(sh|bash)$/.test(main);
  if ((split.cmd.length || f.entrypoint || img.config.entrypoint || shell) && !SERVERS.has(main)) {
    c.status = 'running';
    const r = execIn(w, c, [...c.cmd]);
    // Leaving the shell ends the container, because the shell is its main process.
    if (r.interactive) { w.nest = { argv: ['docker', 'exec', c.name], label: c.name, after: ['docker', ...(f.rm ? ['rm', '-f'] : ['stop']), c.name] }; return `${notes.join('\n')}\nYou are now inside ${c.name}. Type exit to leave.`.trim(); }
    c.status = 'exited';
    c.code = r.code;
    c.logs.push(...r.out.split('\n').filter(Boolean));
    if (f.rm) removeContainer(w, c, true);
    return { out: r.out, err: [notes.join('\n'), r.err].filter(Boolean).join('\n'), code: r.code };
  }
  const r = start(w, c);
  if (f.d || f.detach) return { out: c.id.padEnd(64, '0'), err: notes.join('\n') };
  if (r.ok && !interactive) return { out: c.logs.join('\n'), err: [...notes, 'simulator: the container keeps running. The real command keeps your terminal busy until you press Ctrl+C, unless you use -d.'].join('\n') };
  if (f.rm && !r.ok) removeContainer(w, c, true);
  return { out: c.logs.join('\n'), err: notes.join('\n'), code: r.code ?? 0 };
}

const SERVERS = new Set(['node', 'npm', 'nginx', 'python', 'python3', 'sleep', 'tail', 'postgres', 'redis-server']);
const RUN_VALUED = 'name mount net-alias network-alias shm-size ulimit log-driver log-opt e env p publish v volume network net restart u user m memory cpus env-file w workdir entrypoint h hostname l label pull platform cap-drop cap-add security-opt pids-limit tmpfs';
function splitRun(args) {
  const vals = new Set(RUN_VALUED.split(' '));
  let i = 0;
  while (i < args.length && args[i][0] === '-') {
    const a = args[i];
    const takes = a.startsWith('--') ? !a.includes('=') && vals.has(a.slice(2)) : vals.has(a[a.length - 1]) && ![...a.slice(1, -1)].some((k) => vals.has(k));
    i += takes ? 2 : 1;
  }
  return { opts: args.slice(0, i), image: args[i], cmd: args.slice(i + 1) };
}

function compose({ w, args }) {
  const { f, _ } = getopt(args, 'f file p project-name n tail');
  const [verb, ...names] = _;
  const file = f.f ?? f.file ?? ['compose.yaml', 'compose.yml', 'docker-compose.yml', 'docker-compose.yaml'].find((n) => w.fs.exists(w.path(n))) ?? fail('no configuration file provided: not found');
  const path = w.path(file);
  let spec;
  try { spec = yaml.load(w.fs.read(path)); } catch (e) { if (e instanceof CmdError) throw e; fail(`yaml: ${e.reason ?? e.message}${e.mark ? ` (line ${e.mark.line + 1})` : ''}`, 15); }
  if (!spec?.services || typeof spec.services !== 'object') fail('services must be a mapping', 15);
  const dir = path.slice(0, path.lastIndexOf('/')) || '/';
  const proj = dir.split('/').pop() || 'root';
  const mine = w.docker.containers.filter((c) => c.project === proj);
  const netName = (n) => `${proj}_${n}`;
  if (verb === 'config') return yaml.dump(spec);
  if (verb === 'ps') return table([['NAME', 'IMAGE', 'SERVICE', 'STATUS', 'PORTS'], ...mine.filter((c) => c.status === 'running' || f.a).map((c) => [c.name, c.image, c.service, c.status === 'running' ? 'Up 1 minute' : `Exited (${c.code})`, c.ports.map((p) => `0.0.0.0:${p.h}->${p.c}/tcp`).join(', ')])]);
  if (verb === 'logs') return mine.filter((c) => !names.length || names.includes(c.service)).flatMap((c) => c.logs.map((l) => `${c.service}-1  | ${l}`)).join('\n');
  if (verb === 'exec') { const i = args.indexOf(names[0], args.indexOf('exec')); const c = mine.find((x) => x.service === names[0]) ?? fail(`service "${names[0]}" is not running`); return sub.exec({ w, args: [c.name, ...args.slice(i + 1)] }); }
  if (verb === 'down') {
    w.docker.containers = w.docker.containers.filter((c) => c.project !== proj);
    for (const n of Object.keys(w.docker.networks)) if (n.startsWith(proj + '_')) delete w.docker.networks[n];
    if (f.v || f.volumes) for (const n of Object.keys(w.docker.volumes)) if (n.startsWith(proj + '_')) delete w.docker.volumes[n];
    return mine.map((c) => ` Container ${c.name}  Removed`).concat(` Network ${netName('default')}  Removed`).join('\n');
  }
  if (verb === 'restart') { mine.filter((c) => !names.length || names.includes(c.service)).forEach((c) => start(w, c)); return ''; }
  const out = [];
  if (verb === 'build' || verb === 'up') {
    const order = [];
    const visit = (n, trail = []) => {
      if (order.includes(n)) return;
      if (trail.includes(n)) fail(`dependency cycle detected: ${[...trail, n].join(' -> ')}`, 15);
      const s = spec.services[n] ?? fail(`service "${trail[trail.length - 1]}" depends on undefined service "${n}": invalid compose project`, 15);
      const d = s.depends_on ?? [];
      for (const x of Array.isArray(d) ? d : Object.keys(d)) visit(x, [...trail, n]);
      order.push(n);
    };
    Object.keys(spec.services).forEach((n) => visit(n));
    const nets = Object.keys(spec.networks ?? {});
    if (verb === 'up') for (const n of ['default', ...nets]) if (!w.docker.networks[netName(n)]) { w.docker.networks[netName(n)] = {}; out.push(` Network ${netName(n)}  Created`); }
    for (const n of order) {
      const s = spec.services[n];
      if (!s.image && !s.build) fail(`service "${n}" has neither an image nor a build context specified: invalid compose project`, 15);
      let img;
      if (s.build) {
        const b = typeof s.build === 'string' ? { context: s.build } : s.build;
        img = !(f.build || verb === 'build') && findImage(w, `${proj}-${n}`) || build(w, { dir: resolvePath(b.context ?? '.', dir), file: b.dockerfile, tag: s.image ?? `${proj}-${n}`, args: b.args }).img;
        out.push(` ${proj}-${n}  Built`);
      } else img = need(w, s.image);
      if (verb === 'build') continue;
      const e = s.environment ?? {};
      const sub$ = (v) => String(v ?? '').replace(/\$\{(\w+)(?::-([^}]*))?\}/g, (m, k, d) => w.env[k] ?? dotenv(w, dir)[k] ?? d ?? '');
      const env = Object.fromEntries((Array.isArray(e) ? e.map((x) => [x.slice(0, x.indexOf('=')), x.slice(x.indexOf('=') + 1)]) : Object.entries(e)).map(([k, v]) => [k, sub$(v)]));
      const key = hash(JSON.stringify([s, img.id, env]));
      const old = mine.find((c) => c.service === n);
      if (old && old.key === key && old.status === 'running') { out.push(` Container ${old.name}  Running`); continue; }
      if (old) removeContainer(w, old, true);
      const mounts = (s.volumes ?? []).map((m) => { const x = parseMount(w, m, dir); if (x.type === 'volume') { if (!(x.src in (spec.volumes ?? {}))) fail(`service "${n}" refers to undefined volume ${x.src}: invalid compose project`, 15); x.src = `${proj}_${x.src}`; } return x; });
      const c = createContainer(w, img, { name: s.container_name ?? `${proj}-${n}-1`, env, ports: (s.ports ?? []).map(parsePort), mounts, nets: (Array.isArray(s.networks) ? s.networks : Object.keys(s.networks ?? { default: 1 })).map(netName), aliases: [n], restart: s.restart, user: s.user, project: proj, service: n, cmd: typeof s.command === 'string' ? splitArgs(s.command) : s.command });
      c.key = key;
      const r = start(w, c);
      out.push(` Container ${c.name}  ${r.ok ? 'Started' : `Exited (${r.code})`}`);
    }
    if (verb === 'up' && !f.d && !f.detach) out.push(...w.docker.containers.filter((c) => c.project === proj && (!names.length || names.includes(c.service))).flatMap((c) => c.logs.map((l) => `${c.service}-1  | ${l}`)), ...(w.docker.containers.some((c) => c.project === proj && c.status === 'running') ? ['simulator: the containers keep running. The real command keeps your terminal busy until you press Ctrl+C, unless you use -d.'] : []));
    return out.join('\n');
  }
  return fail(absent(`docker compose ${verb}`));
}

const dotenv = (w, dir) => Object.fromEntries((w.fs.get(dir + '/.env')?.c ?? '').split('\n').filter((l) => l.includes('=') && l[0] !== '#').map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

export const docker = {
  docker({ w, args, stdin }) {
    const [cmd, ...rest] = args;
    if (!cmd || cmd === '--help' || cmd === 'help') return `Usage:  docker [OPTIONS] COMMAND\n\nA self-sufficient runtime for containers\n\nCommands simulated on this site:\n  ${Object.keys(sub).join('\n  ')}\n\nRun 'docker COMMAND --help' for more information on a command.`;
    if (cmd === '--version') return sub.version();
    const fn = Object.hasOwn(sub, cmd) ? sub[cmd] : fail(absent(`docker ${cmd}`));
    return fn({ w, args: rest, stdin });
  },
  'docker-compose': ({ w, args }) => compose({ w, args }),
};
export { findImage };
