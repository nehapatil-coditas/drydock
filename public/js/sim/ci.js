// A workflow runner for GitHub Actions style YAML. Each job gets a fresh machine, as on a hosted runner.
import * as yaml from '../../vendor/js-yaml.mjs';
import { getopt } from './shell.js';
import { CmdError, globToRe } from './vfs.js';
import { hash, table } from './util.js';
import { ancestors, commitTo, findRepo } from './git.js';

const fail = (m, code = 1) => { const e = new CmdError(m, code); e.raw = true; throw e; };

// ---- a very small arithmetic evaluator, so tests check the learner's real code --------------------

export function calc(src, vars) {
  const t = src.match(/\d+(?:\.\d+)?|[A-Za-z_]\w*|[-+*/()]/g) ?? [];
  let i = 0;
  const atom = () => {
    const x = t[i++];
    if (x === '(') { const v = sum(); if (t[i++] !== ')') throw new Error('Unexpected token'); return v; }
    if (x === '-') return -atom();
    if (/^\d/.test(x ?? '')) return Number(x);
    if (x != null && x in vars) return vars[x];
    throw new Error(x == null ? 'Unexpected end of input' : /\w/.test(x) ? `${x} is not defined` : `Unexpected token '${x}'`);
  };
  const prod = () => { let v = atom(); while (t[i] === '*' || t[i] === '/') v = t[i++] === '*' ? v * atom() : v / atom(); return v; };
  const sum = () => { let v = prod(); while (t[i] === '+' || t[i] === '-') v = t[i++] === '+' ? v + prod() : v - prod(); return v; };
  const v = sum();
  if (i < t.length) throw new Error(`Unexpected token '${t[i]}'`);
  return v;
}

function runTests(w) {
  const files = w.fs.walk(w.cwd).filter((p) => /\.test\.js$/.test(p) && !p.includes('/node_modules/'));
  if (!files.length) return { err: 'Could not find any test files', code: 1 };
  const fns = {};
  for (const p of w.fs.walk(w.cwd).filter((x) => x.endsWith('.js') && !/\.test\.js$/.test(x) && !x.includes('/node_modules/'))) {
    const src = w.fs.get(p).c;
    for (const m of src.matchAll(/export const (\w+) = \(([^)]*)\) =>\s*([^;\n]+)/g)) fns[m[1]] = [m[2], m[3]];
    for (const m of src.matchAll(/export function (\w+)\(([^)]*)\)\s*\{\s*return ([^;}]+)/g)) fns[m[1]] = [m[2], m[3]];
  }
  let out = 'TAP version 13\n';
  let bad = 0;
  let n = 0;
  for (const p of files) for (const m of w.fs.get(p).c.matchAll(/test\('([^']+)',\s*\(\)\s*=>\s*(?:\{\s*)?assert\.equal\((\w+)\(([^)]*)\),\s*(-?[\d.]+)\)/g)) {
    n++;
    let got;
    try {
      const fn = fns[m[2]];
      if (!fn) throw new Error(`${m[2]} is not a function`);
      const args = m[3].split(',').map((x) => Number(x));
      got = Math.round(calc(fn[1], Object.fromEntries(fn[0].split(',').map((a, k) => [a.trim(), args[k]]))) * 1e6) / 1e6;
    } catch (e) { got = e.message; }
    const ok = got === Number(m[4]);
    if (!ok) bad++;
    out += ok ? `ok ${n} - ${m[1]}\n` : `not ok ${n} - ${m[1]}\n  AssertionError: Expected values to be strictly equal:\n  actual: ${got}, expected: ${m[4]}\n  at ${p.slice(w.cwd.length + 1)}\n`;
  }
  return { out: `${out}# tests ${n}\n# pass ${n - bad}\n# fail ${bad}\n`, code: bad || !n ? 1 : 0 };
}

// ---- workflows --------------------------------------------------------------------------------

const list = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);

function triggers(on, event, branch) {
  if (typeof on === 'string') return on === event;
  if (Array.isArray(on)) return on.includes(event);
  if (!on || !(event in on)) return false;
  const b = list(on[event]?.branches);
  return !b.length || b.some((g) => globToRe(g.replace('**', '*')).test(branch));
}

function expr(s, c) {
  const val = (e) => {
    e = e.trim();
    if (/^'.*'$/.test(e)) return e.slice(1, -1);
    if (e.includes('&&')) return e.split('&&').every((x) => val(x)) ;
    if (e.includes('||')) { for (const x of e.split('||')) { const v = val(x); if (v) return v; } return ''; }
    const m = /^(.+?)\s*(==|!=)\s*(.+)$/.exec(e);
    if (m) return (String(val(m[1])) === String(val(m[3]))) === (m[2] === '==');
    if (e === 'always()') return true;
    if (e === 'failure()') return c.failed;
    if (e === 'success()') return !c.failed;
    return e.split('.').reduce((o, k) => o?.[k], c.ctx) ?? '';
  };
  return typeof s === 'string' ? s.replace(/\$\{\{(.*?)\}\}/g, (m, e) => String(val(e))) : s;
}
const cond = (s, c) => { if (s == null) return !c.failed; if (typeof s === 'boolean') return s; const e = String(s).replace(/^\$\{\{|\}\}$/g, ''); const v = expr(`\${{${e}}}`, c); return !['', 'false'].includes(v) && (!c.failed || /always\(\)|failure\(\)/.test(e)); };

export function runWorkflows(w, url, event, branch, sha, commit, base) {
  const names = Object.keys(commit.tree).filter((p) => /^\.github\/workflows\/[^/]+\.ya?ml$/.test(p));
  const out = [];
  for (const p of names) {
    let wf;
    const id = 1000 + w.ci.runs.length + 1;
    const run = { id, file: p, name: p.split('/').pop(), event, branch, sha, status: 'success', jobs: [] };
    try { wf = yaml.load(commit.tree[p]); } catch (e) { w.ci.runs.unshift({ ...run, status: 'failure', error: `Invalid workflow file: ${p}: ${e.reason}${e.mark ? ` (line ${e.mark.line + 1})` : ''}` }); out.push(`Workflow ${p} is not valid YAML`); continue; }
    if (!wf || !triggers(wf.on, event, base ?? branch)) continue;
    run.name = wf.name ?? run.name;
    w.ci.runs.unshift(run);
    const invalid = !wf.jobs || typeof wf.jobs !== 'object' ? 'jobs is required' : Object.entries(wf.jobs).map(([n, j]) => (!j?.['runs-on'] ? `job '${n}' needs runs-on` : !Array.isArray(j.steps) ? `job '${n}' needs steps` : list(j.needs).find((x) => !wf.jobs[x]) ? `job '${n}' depends on unknown job '${list(j.needs).find((x) => !wf.jobs[x])}'` : null)).find(Boolean);
    if (invalid) { run.status = 'failure'; run.error = `Invalid workflow file: ${p}: ${invalid}`; out.push(run.error); continue; }
    const done = {};
    let left = Object.entries(wf.jobs);
    while (left.length) {
      const next = left.filter(([, j]) => list(j.needs).every((n) => done[n]));
      if (!next.length) { run.status = 'failure'; run.error = 'Invalid workflow file: jobs form a dependency cycle'; break; }
      for (const [n, j] of next) {
        const upstream = list(j.needs).some((x) => done[x].status !== 'success');
        const ctx = { github: { ref: event === 'pull_request' ? 'refs/pull/1/merge' : `refs/heads/${branch}`, ref_name: branch, sha, event_name: event, repository: url.replace(/^.*?[:/]{1,3}[^/]+\//, '').replace(/\.git$/, ''), actor: 'dev' }, secrets: w.ci.secrets, env: { ...wf.env, ...j.env }, runner: { os: 'Linux' } };
        const job = { name: n, needs: list(j.needs), steps: [], status: 'success' };
        if (upstream && !/always\(\)|failure\(\)/.test(String(j.if ?? ''))) job.status = 'skipped';
        else if (!cond(j.if, { ctx, failed: false })) job.status = 'skipped';
        else runJob(w, j, job, ctx, commit);
        done[n] = job;
        run.jobs.push(job);
      }
      left = left.filter(([n]) => !done[n]);
    }
    if (run.jobs.some((j) => j.status === 'failure')) run.status = 'failure';
    out.push(`remote: Workflow "${run.name}" run #${id}: ${run.status}. See: gh run view ${id}`);
  }
  return out.join('\n');
}

// A push also re-runs pull request checks when the branch has an open pull request.
export function onPush(w, url, branch, id, commit) {
  const pr = w.remotes[url].prs?.find((p) => p.head === branch && p.state === 'OPEN');
  return [runWorkflows(w, url, 'push', branch, id, commit), pr ? runWorkflows(w, url, 'pull_request', branch, id, commit, pr.base) : ''].filter(Boolean).join('\n');
}

function runJob(w, j, job, ctx, commit) {
  const m = w.child({}, { user: 'runner', host: 'runner', cwd: '/work', env: { CI: 'true', HOME: '/home/runner', PATH: '/usr/bin:/bin', GITHUB_SHA: ctx.github.sha, GITHUB_REF: ctx.github.ref } });
  m.fs.seed({ '/work': null, '/home/runner': null }, 'runner');
  m.fs.user = 'runner';
  m.origin = { kind: 'runner' };
  m.docker.registry = w.docker.registry;
  m.sharedRegistry = w.docker.registry;
  m.k8s = w.k8s;
  m.apps = w.apps;
  const c = { ctx, failed: false };
  const mask = (s) => Object.values(ctx.secrets).filter((v) => v.length > 2).reduce((t, v) => t.replaceAll(v, '***'), s);
  j.steps.forEach((s, i) => {
    const step = { name: s.name ?? (s.uses ? `Run ${s.uses}` : `Run ${String(s.run ?? '').split('\n')[0]}`), status: 'success', log: '' };
    job.steps.push(step);
    if (!cond(s.if, c)) { step.status = 'skipped'; return; }
    let r = { out: '', err: '', code: 0 };
    const env = Object.fromEntries(Object.entries({ ...ctx.env, ...s.env }).map(([k, v]) => [k, expr(String(v ?? ''), c)]));
    if (s.uses) {
      const act = s.uses.split('@')[0];
      const withs = Object.fromEntries(Object.entries(s.with ?? {}).map(([k, v]) => [k, expr(String(v), c)]));
      if (!s.uses.includes('@')) r = { out: '', err: `Error: ${s.uses} must include a version, for example ${s.uses}@v4`, code: 1 };
      else if (act === 'actions/checkout') { m.fs.seed(Object.fromEntries(Object.entries(commit.tree).map(([p, x]) => [`/work/${p}`, { c: x, m: /\.sh$/.test(p) ? 0o755 : 0o644 }])), 'runner'); r.out = `Checked out ${ctx.github.sha.slice(0, 7)}`; }
      else if (act === 'docker/login-action') r = withs.password ? ((m.docker.auth = withs.registry ?? 'docker.io'), { out: 'Login Succeeded!', err: '', code: 0 }) : { out: '', err: 'Error: Username and password required', code: 1 };
      else r.out = `${act}: ok`;
    } else if (s.run) {
      const saved = { ...m.env };
      Object.assign(m.env, env);
      if (s['working-directory']) m.cwd = `/work/${s['working-directory']}`;
      m.lastCode = 0;
      m.strict = true;
      r = m.runScript(`set -e\n${expr(s.run, c)}`);
      m.strict = false;
      m.exited = false;
      m.cwd = '/work';
      m.env = saved;
    } else r = { out: '', err: `Error: step ${i + 1} must have either uses or run`, code: 1 };
    step.log = mask((r.out + r.err).trimEnd());
    if (r.code) { step.log += `\nError: Process completed with exit code ${r.code}.`; if (s['continue-on-error']) return; step.status = 'failure'; c.failed = true; job.status = 'failure'; }
  });
}

// ---- commands ---------------------------------------------------------------------------------

export const ci = {
  npm({ w, args }) {
    const [v, ...r] = args;
    const p = w.path('package.json');
    if (!w.fs.exists(p)) fail(`npm error code ENOENT\nnpm error enoent Could not read package.json: open '${p}'`, 254);
    let pkg;
    try { pkg = JSON.parse(w.fs.read(p)); } catch (e) { if (e instanceof CmdError) throw e; fail('npm error code EJSONPARSE\nnpm error JSON.parse Failed to parse package.json', 1); }
    if (['ci', 'install', 'i'].includes(v)) {
      if (v === 'ci' && !w.fs.exists(w.path('package-lock.json'))) fail('npm error code EUSAGE\nnpm error The `npm ci` command can only install with an existing package-lock.json', 1);
      w.fs.mkdirp(w.path('node_modules'));
      w.fs.write(w.path('node_modules/.package-lock.json'), '{}');
      return 'added 214 packages in 6s';
    }
    const name = v === 'run' ? r[0] : v === 'test' || v === 't' ? 'test' : v === 'start' ? 'start' : fail(`simulator: npm ${v ?? ''} is not simulated. npm ci, npm test and npm run <script> are.`);
    const s = pkg.scripts?.[name] ?? fail(`npm error Missing script: "${name}"`);
    const res = w.runScript(s);
    return { ...res, out: `\n> ${pkg.name ?? 'app'}@${pkg.version ?? '1.0.0'} ${name}\n> ${s}\n\n${res.out}` };
  },
  node({ w, args }) {
    if (args[0] === '--version' || args[0] === '-v') return 'v22.11.0';
    if (args[0] === '--test') return runTests(w);
    return fail('simulator: outside containers only "node --test" is simulated.');
  },
  eslint({ w, args }) {
    if (!w.fs.exists(w.path('node_modules'))) fail('sh: eslint: not found. Run npm ci first.', 127);
    const root = w.path(args.filter((a) => a[0] !== '-')[0] ?? '.');
    const out = [];
    for (const p of w.fs.walk(root).filter((x) => x.endsWith('.js') && !x.includes('/node_modules/'))) w.fs.get(p).c.split('\n').forEach((l, i, all) => {
      const m = /^\s*(?:const|let) (\w+) =/.exec(l);
      if (m && all.join('\n').match(new RegExp(`\\b${m[1]}\\b`, 'g')).length === 1) out.push(`${p}\n  ${i + 1}:7  error  '${m[1]}' is assigned a value but never used  no-unused-vars`);
      if (/^\s*var /.test(l)) out.push(`${p}\n  ${i + 1}:1  error  Unexpected var, use let or const instead  no-var`);
    });
    return out.length ? { out: `${out.join('\n')}\n\n${out.length} problem(s)`, code: 1 } : '';
  },
  gh({ w, args, stdin }) {
    const { f, _ } = getopt(args, 'b body t title B base H head m L');
    const [g, v, a] = _;
    const runs = w.ci.runs;
    if (g === 'run') {
      if (v === 'list') return runs.length ? table([['STATUS', 'WORKFLOW', 'BRANCH', 'EVENT', 'ID', 'COMMIT'], ...runs.map((r) => [r.status, r.name, r.branch, r.event, r.id, r.sha.slice(0, 7)])]) : 'no runs found. Push a branch that has a workflow in .github/workflows/.';
      const run = a ? runs.find((r) => String(r.id) === a) ?? fail(`could not find any workflow run with ID ${a}`) : runs[0] ?? fail('no runs found');
      if (v === 'rerun') { const rem = Object.entries(w.remotes).find(([, x]) => x.objects[run.sha]); return runWorkflows(w, rem[0], run.event, run.branch, run.sha, rem[1].objects[run.sha]).replaceAll('remote: ', ''); }
      if (v !== 'view' && v !== 'watch') fail('Modelled here: gh run list | view [id] [--log] [--log-failed] | watch | rerun <id>');
      if (run.error) return { out: `X ${run.name} #${run.id}\n${run.error}`, code: 1 };
      const mark = { success: '+', failure: 'X', skipped: '-' };
      if (f.log || f['log-failed']) return run.jobs.flatMap((j) => j.steps.filter((s) => (f.log ? s.status !== 'skipped' : s.status === 'failure')).map((s) => `--- ${j.name} / ${s.name}\n${s.log}`)).join('\n\n') || 'No failed steps.';
      return `${mark[run.status]} ${run.branch} ${run.name} #${run.id} (${run.event}, ${run.sha.slice(0, 7)})\n\nJOBS\n${run.jobs.map((j) => `${mark[j.status]} ${j.name}${j.status === 'skipped' ? ' (skipped)' : ''}\n${j.steps.map((s) => `  ${mark[s.status]} ${s.name}`).join('\n')}`).join('\n')}\n${run.status === 'failure' ? `\nTo see what failed: gh run view ${run.id} --log-failed` : ''}`;
    }
    if (g === 'secret') { if (v === 'set') { w.ci.secrets[a ?? fail('secret name is required')] = f.b ?? f.body ?? (stdin?.trim() || fail('pass the value with --body')); return `Set Actions secret ${a}`; } return table([['NAME'], ...Object.keys(w.ci.secrets).map((k) => [k])]); }
    if (g === 'pr') {
      const { r } = findRepo(w) ?? fail('fatal: not a git repository', 128);
      const rem = w.remotes[r.url];
      const head = f.H ?? f.head ?? r.HEAD.ref;
      const base = f.B ?? f.base ?? 'main';
      if (!rem) fail('no git remotes found');
      const prs = (rem.prs ??= []);
      if (v === 'create') {
        if (head === base) fail(`must be on a branch named differently than "${base}"`);
        if (!rem.heads[head]) fail(`aborted: push the branch first with git push -u origin ${head}`);
        if (prs.some((p) => p.head === head && p.state === 'OPEN')) fail(`a pull request for branch "${head}" already exists`);
        const pr = { n: prs.length + 1, head, base, title: f.t ?? f.title ?? rem.objects[rem.heads[head]].msg, state: 'OPEN' };
        prs.push(pr);
        return `Created pull request #${pr.n}: ${pr.title}\n${runWorkflows(w, r.url, 'pull_request', head, rem.heads[head], rem.objects[rem.heads[head]], base)}`;
      }
      if (v === 'list') return table([['ID', 'TITLE', 'BRANCH', 'STATE'], ...prs.map((p) => [`#${p.n}`, p.title, p.head, p.state])]);
      const pr = prs.find((p) => (a ? String(p.n) === a || p.head === a : p.head === head) && p.state === 'OPEN') ?? fail(`no open pull requests found for branch "${head}"`);
      const last = runs.find((x) => x.branch === pr.head && x.sha === rem.heads[pr.head]);
      if (v === 'checks' || v === 'view') return `#${pr.n} ${pr.title} (${pr.head} -> ${pr.base})\n${last ? last.jobs.map((j) => `${j.status}\t${j.name}`).join('\n') : 'no checks reported'}`;
      if (v !== 'merge') fail('Modelled here: gh pr create | list | checks | merge');
      if (rem.requireChecks && last?.status !== 'success') fail('X Pull request is not mergeable: the required status checks have not passed.');
      if (!ancestors(rem.objects, rem.heads[pr.head]).has(rem.heads[pr.base])) fail('X Pull request is not mergeable: the branch is out of date. Merge or rebase onto main and push.');
      const id = commitTo(w, rem, f.squash ? pr.title : `Merge pull request #${pr.n} from ${pr.head}`, f.squash ? [rem.heads[pr.base]] : [rem.heads[pr.base], rem.heads[pr.head]], rem.objects[rem.heads[pr.head]].tree);
      rem.heads[pr.base] = id;
      pr.state = 'MERGED';
      return `Merged pull request #${pr.n}\n${runWorkflows(w, r.url, 'push', pr.base, id, rem.objects[id])}`;
    }
    if (g === 'workflow') return 'Workflow files live in .github/workflows/. Use gh run list to see runs.';
    return fail('Modelled here: gh run, gh pr, gh secret');
  },
  sha256sum: ({ w, args }) => args.map((a) => `${(hash(w.fs.read(w.path(a))) + hash('x' + w.fs.read(w.path(a)))).slice(0, 64)}  ${a}`).join('\n'),
};
