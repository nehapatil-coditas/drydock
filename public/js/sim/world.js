// A World is one simulated machine plus everything it can reach. State is plain JSON, tools are functions over it.
import { parse, expandWord, expandText, ShellError } from './shell.js';
import { VFS, CmdError, resolvePath } from './vfs.js';
import { COMMANDS, servicePort, readConfig, hash } from './util.js';
import { linux } from './linux.js';
import { git, findRepo } from './git.js';
import { guard, noCommand } from './guard.js';
import { docker, dockerHttp } from './docker.js';
import { k8s, k8sHttp, reconcile } from './k8s.js';
import { terraform } from './terraform.js';
import { ci, onPush } from './ci.js';
import { prom, promHttp } from './prom.js';
import { aws, awsHttp, cloudTick } from './aws.js';

Object.assign(COMMANDS, linux, git, docker, k8s, terraform, ci, prom, aws);
const BUILTIN = new Set(['cd', 'export', 'unset', 'kill', 'exit', 'set', 'test', '[']);
const MAX_DEPTH = 12;
const MAX_OUT = 200_000;

export class World {
  constructor(init = {}) {
    this.user = 'dev';
    this.host = 'drydock';
    this.cwd = '/home/dev';
    this.env = { HOME: '/home/dev', USER: 'dev', PATH: '/usr/local/bin:/usr/bin:/bin', SHELL: '/bin/bash' };
    this.tick = 0;
    this.lastCode = 0;
    this.seen = [];
    this.services = {};
    this.procs = [];
    this.ghosts = [];
    this.disk = { dev: '/dev/sda1', total: 20e9, base: 6e9 };
    this.repos = {};
    this.remotes = {};
    this.docker = { images: [], containers: [], networks: { bridge: {}, host: {}, none: {} }, volumes: {}, registry: {}, cache: {} };
    this.k8s = null;
    this.apps = {};
    this.cloud = {};
    this.tf = {};
    this.ci = { runs: [], secrets: {}, deployed: null };
    this.metrics = [];
    this.alerts = { loaded: [], rules: [] };
    this.nest = null; // an open shell in a container: { argv, label, after, bye }
    this.inside = null;
    this.pending = null;
    this.depth = 0;
    const { files, ...rest } = init;
    Object.assign(this, structuredClone(rest));
    this.onPush = (url, branch, id, commit) => onPush(this, url, branch, id, commit);
    this.fs = new VFS();
    this.fs.seed({ '/tmp': { d: 1, m: 0o777 }, '/etc': null, '/var/log': null, '/usr/bin': null, '/root': { d: 1, m: 0o700 } });
    this.fs.seed({ '/home/dev': null }, 'dev');
    this.fs.seed({ '/etc/hostname': this.host + '\n', '/etc/os-release': 'PRETTY_NAME="Drydock Linux (simulated)"\nID=drydock\n' });
    for (const [p, v] of Object.entries(files ?? {})) this.fs.seed({ [p]: v }, p.startsWith('/home/dev') ? 'dev' : 'root');
    if (!this.fs.exists(this.cwd)) this.fs.seed({ [this.cwd]: null }, 'dev');
    this.fs.freeBytes = () => this.disk.total - this.used();
    this.fs.user = this.user;
    for (const s of Object.values(this.services)) if (s.state === 'active') readConfig(this, s);
    if (this.k8s) reconcile(this);
    cloudTick(this);
  }

  used() {
    let n = this.disk.base;
    for (const p in this.fs.nodes) n += this.fs.size(p);
    for (const g of this.ghosts) n += g.size;
    return n;
  }

  path(p) { return resolvePath(p, this.cwd); }
  saw(re) { return this.seen.some((s) => re.test(s)); }
  // The outputs from the last one that matches: what the learner saw since then.
  since(re) { return this.seen.slice(Math.max(0, this.seen.findLastIndex((s) => re.test(s)))); }
  id(seed, len = 12) { return hash(`${seed}:${this.tick}:${(this.idn = (this.idn ?? 0) + 1)}`).slice(0, len); }
  // Lets time pass in small steps, so that everything that happens on the way does happen.
  pass(ticks) { for (let i = 0; i < ticks; i++) { this.tick++; if (this.k8s) reconcile(this); } }
  now() { return new Date(Date.UTC(2027, 0, 4, 9, 0, 0) + this.tick * 20000); }

  child(files, opts = {}) {
    const c = new World({ files, ...opts });
    c.parent = this;
    c.depth = this.depth + 1;
    c.tick = this.tick;
    return c;
  }

  // Each line in a container runs on a new small computer. The place, the variables and the empty directories stay.
  keepPlace(child, run) {
    const n = this.inside;
    if (n?.cwd) { for (const d of n.dirs) if (!child.fs.exists(d)) child.fs.mkdirp(d); Object.assign(child, { cwd: n.cwd, env: { ...n.env }, lastCode: n.code }); }
    const r = run(child);
    if (n) Object.assign(n, { cwd: child.cwd, env: { ...child.env }, code: r.code, dirs: Object.keys(child.fs.nodes).filter((p) => child.fs.isDir(p)) });
    return r;
  }

  envApi() {
    return {
      home: this.env.HOME ?? '/root',
      get: (k) => (k === '?' ? String(this.lastCode) : k === 'PWD' ? this.cwd : this.env[k]),
      sub: (cmd) => this.runScript(cmd).out,
      glob: (g) => this.fs.glob(g, this.cwd),
    };
  }

  // Entry point for one line typed by the learner.
  exec(line) {
    this.tick++;
    this.clear = false;
    this.edit = null;
    let res;
    if (this.pending) {
      const p = this.pending;
      this.pending = null;
      // Terraform asks for the value of a variable, or for a yes.
      if (p.name) res = this.runArgv([...p.argv, '-var', `${p.name}=${line}`]);
      else { this.approved = line.trim() === 'yes'; res = this.approved ? this.runArgv(p.argv) : { out: `\n${p.approve} cancelled.\n`, err: '', code: 1 }; }
    } else if (this.nest) res = this.execNested(line);
    else res = this.runScript(line);
    res.out = nl(res.out);
    this.lastCode = res.code;
    if (this.k8s) reconcile(this);
    cloudTick(this);
    this.seen.push((res.out + '\n' + res.err).slice(0, 20000));
    if (this.seen.length > 150) this.seen.shift();
    return res;
  }

  execNested(line) {
    const n = this.nest;
    if (/^\s*(exit|logout)(\s+\d+)?\s*$/.test(line)) {
      this.nest = null;
      if (n.after) this.runArgv(n.after);
      return { out: `exit\n${n.bye ?? ''}`, err: '', code: Number(/\d+/.exec(line)?.[0] ?? 0) };
    }
    this.inside = n;
    try { return this.runArgv([...n.argv, 'sh', '-c', line]); } finally { this.inside = null; }
  }

  runScript(src) {
    if (++this.depth > MAX_DEPTH) { this.depth--; return { out: '', err: 'bash: maximum nesting level exceeded\n', code: 1 }; }
    let out = '';
    let err = '';
    let code = this.lastCode;
    const strict = this.strict;
    try {
      if (/^\s*(for|while|until|if|case)\s/.test(src)) throw new ShellError('simulator: loops and conditions are real shell, but this site does not simulate them. Type the commands one by one.');
      if (src.includes('$((')) throw new ShellError('simulator: $(( )) is real shell, but this site does not simulate it.');
      for (const item of parse(src)) {
        if (item.op === '&&' && code !== 0) continue;
        if (item.op === '||' && code === 0) continue;
        const r = this.runPipeline(item.pipeline);
        out += r.out;
        err += r.err;
        code = r.code;
        this.lastCode = code;
        if (out.length > MAX_OUT) { out = out.slice(0, MAX_OUT) + '\n[output truncated]\n'; break; }
        if (this.exited || (this.strict && code !== 0)) break;
      }
    } catch (e) {
      if (!(e instanceof ShellError) && !(e instanceof CmdError)) throw e;
      err += e.message.startsWith('simulator:') ? `${e.message}\n` : `bash: ${e.message}\n`;
      code = 2;
    } finally {
      this.depth--;
      if (!this.depth) { this.strict = strict; this.exited = false; }
    }
    return { out, err, code };
  }

  runPipeline(cmds) {
    let stdin = null;
    let err = '';
    let code = 0;
    for (const cmd of cmds) {
      const api = this.envApi();
      const words = [...cmd.words];
      const assigns = {};
      while (words.length && !words[0][0].q && /^[A-Za-z_]\w*=/.test(words[0][0].t)) {
        const v = expandWord(words.shift(), api).join(' ');
        assigns[v.slice(0, v.indexOf('='))] = v.slice(v.indexOf('=') + 1);
      }
      const argv = words.flatMap((w) => expandWord(w, api));
      let input = stdin;
      let r;
      let shown = ''; // the file name as it was typed
      try {
        for (const rd of cmd.redirs) {
          if (rd.op === '<') input = this.fs.read(this.path(shown = expandWord(rd.word, api).join(' ')));
          if (rd.op === '<<') input = rd.body[0].q === "'" ? rd.body[0].t : expandText(rd.body[0].t, api);
        }
        if (!argv.length) {
          Object.assign(this.env, assigns);
          r = { out: '', err: '', code: 0 };
        } else {
          const saved = { ...this.env };
          shown = '';
          Object.assign(this.env, assigns);
          r = this.runArgv(argv, input);
          if (Object.keys(assigns).length) for (const k in assigns) { if (k in saved) this.env[k] = saved[k]; else delete this.env[k]; }
        }
        for (const rd of cmd.redirs) {
          if (rd.op === '2>&1') { r.out += r.err; r.err = ''; continue; }
          if (rd.op[0] === '<') continue;
          const target = this.path(shown = expandWord(rd.word, api).join(' '));
          const text = rd.op[0] === '2' ? r.err : rd.op === '&>' ? r.out + r.err : r.out;
          if (rd.op[0] === '2') r.err = '';
          else { r.out = ''; if (rd.op === '&>') r.err = ''; }
          if (target !== '/dev/null') this.fs.write(target, text, rd.op.endsWith('>>'));
        }
      } catch (e) {
        if (!(e instanceof CmdError)) throw e;
        r = { out: '', err: `bash: ${shown ? e.message.replace(this.path(shown), shown) : e.message}\n`, code: e.code };
      }
      stdin = r.out;
      err += r.err;
      code = r.code;
    }
    return { out: stdin ?? '', err, code };
  }

  runArgv(argv, stdin = null) {
    const [name, ...args] = argv;
    const fn = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : null;
    try {
      if (!fn) {
        if (name.includes('/')) return this.runFile(name, args);
        return noCommand(name, this.origin?.kind ? 'sh' : 'bash');
      }
      const no = guard(name, args);
      // Git first looks for a repository, and only then at most of the options.
      if (no && !(no.late && !findRepo(this))) return { out: no.out, err: no.err, code: no.code };
      const r = fn({ w: this, name, args, stdin });
      if (typeof r === 'string' || r == null) return { out: nl(r ?? ''), err: '', code: 0 };
      return { out: EXACT.has(name) ? r.out ?? '' : nl(r.out ?? ''), err: nl(r.err ?? ''), code: r.code ?? 0 };
    } catch (e) {
      if (e instanceof CmdError || e instanceof ShellError) return { out: nl(e.out ?? ''), err: nl(e.raw || e.message.startsWith('simulator:') ? e.message : `${BUILTIN.has(name) ? 'bash: ' : ''}${name}: ${e.message}`), code: e.code ?? 1 };
      throw e;
    }
  }

  runFile(name, args) {
    const p = this.path(name);
    const n = this.fs.get(p);
    if (!n) return { out: '', err: `bash: ${name}: No such file or directory\n`, code: 127 };
    if (n.t === 'd') return { out: '', err: `bash: ${name}: Is a directory\n`, code: 126 };
    if (!this.fs.can(p, 1) || !(n.m & 0o111)) return { out: '', err: `bash: ${name}: Permission denied\n`, code: 126 };
    return this.runShellFile(p, args);
  }

  runShellFile(p, args) {
    const src = this.fs.read(p);
    if (/^\s*(for|while|if|case|function)\b/m.test(src)) {
      return { out: '', err: `simulator: ${p} uses loops, conditions or functions. They are real shell, but this site does not simulate them.\n`, code: 2 };
    }
    const saved = { ...this.env };
    const strict = this.strict;
    this.strict = false;
    args.forEach((a, i) => { this.env[String(i + 1)] = a; });
    const r = this.runScript(src);
    this.strict = strict;
    this.exited = false;
    this.env = saved;
    return r;
  }

  // Resolves an HTTP request made from this machine. Returns { code, body } or { err, exit }.
  http(url, from = {}) {
    const m = /^(?:https?:\/\/)?([^/:?]+)(?::(\d+))?([^?]*)(\?.*)?$/.exec(url);
    if (!m) return { err: 'URL rejected: Malformed input to a URL function', exit: 3 };
    const req = { host: m[1], port: Number(m[2] ?? (url.startsWith('https') ? 443 : 80)), path: m[3] || '/', query: m[4] ?? '', from };
    if (this.parent) return this.parent.httpFrom(req, this.origin ?? {});
    return this.httpFrom(req, {});
  }

  httpFrom(req, origin) {
    const local = req.host === 'localhost' || req.host === '127.0.0.1' || req.host === this.host;
    const r = dockerHttp(this, req, origin) ?? k8sHttp(this, req, origin);
    if (r) return r;
    if (local && !origin.kind) {
      const svc = Object.values(this.services).find((s) => s.state === 'active' && servicePort(this, s) === req.port);
      if (svc) return (svc.name === 'prometheus' && promHttp(this, req)) || serviceResponse(this, svc, req);
      return { err: `Failed to connect to ${req.host} port ${req.port} after 0 ms: Connection refused`, exit: 7 };
    }
    const cloud = awsHttp(this, req);
    if (cloud) return cloud;
    const ext = this.sites?.[req.host];
    if (ext) return { code: 200, body: ext };
    if (local) return { err: `Failed to connect to ${req.host} port ${req.port} after 0 ms: Connection refused`, exit: 7 };
    return { err: `Could not resolve host: ${req.host}`, exit: 6 };
  }
}

function serviceResponse(w, s, req) {
  if (s.upstream) {
    const m = new RegExp(s.upstream.re, 'm').exec(s.conf ?? w.fs.get(s.upstream.file)?.c ?? '');
    if (m) {
      const up = Object.values(w.services).find((x) => x.state === 'active' && servicePort(w, x) === Number(m[1]));
      if (!up) return { code: 502, body: '<h1>502 Bad Gateway</h1>\n' };
      return serviceResponse(w, up, req);
    }
  }
  if (s.root) {
    const f = s.root + (req.path === '/' ? '/index.html' : req.path);
    const n = w.fs.get(f);
    if (!n) return { code: 404, body: '<h1>404 Not Found</h1>\n' };
    if (!(n.m & 0o004) && n.o !== s.user) return { code: 403, body: '<h1>403 Forbidden</h1>\n' };
    return { code: 200, body: n.c };
  }
  return { code: 200, body: s.body ?? 'ok\n' };
}

// These print a last line without a line break when there is none. That matters in a pipe: echo -n secret | base64.
const EXACT = new Set(['echo', 'printf', 'base64', 'sed', 'awk', 'cat', 'tr', 'bash', 'sh', 'sudo', 'env']);
const nl = (s) => (s && !s.endsWith('\n') ? s + '\n' : s);

export { CmdError, COMMANDS };
