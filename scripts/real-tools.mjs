// Writes public/js/sim/real.js: which commands and options the real tools have, so the simulator can refuse what they refuse.
// Only names and usage lines are kept, not the help texts. Needs docker, git, kubectl, terraform, aws and the GNU tools. It starts nothing
// and reads no account or cluster: it only asks for help. Run it from Git Bash: node scripts/real-tools.mjs
import { execFile } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cwd = mkdtempSync(join(tmpdir(), 'real-tools-'));
const env = { ...process.env, KUBECONFIG: join(cwd, 'none'), LC_ALL: 'C', CHECKPOINT_DISABLE: '1', NO_COLOR: '1' };
let free = 8;
const waiting = [];
const run = async (cmd, ...args) => {
  if (free) free -= 1; else await new Promise((ok) => { waiting.push(ok); });
  const text = await new Promise((ok) => { execFile(cmd, args, { cwd, env, timeout: 30000, maxBuffer: 1e7 }, (e, out, err) => ok(`${out}\n${err}`.replace(/\r/g, ''))); });
  if (waiting.length) waiting.shift()(); else free += 1;
  return text;
};
const words = (s) => s.trim().split(/\s+/);
// "m= message= a all color?" : = takes a value, ? may have one after an equals sign.
const pack = (flags) => [...new Set(flags)].sort().join(' ');
const flag = (list, short, long, kind) => { if (short) list.push(short + (kind === '?' ? '?' : kind)); if (long) list.push(long + kind); };
const all = async (names, fn) => Object.fromEntries(await Promise.all(names.map(async (n) => [n, await fn(n)])));

const docker = async () => {
  const commands = (t) => [...t.matchAll(/^ {2}([a-z][\w-]*)\*? {2,}\S/gm)].map((m) => m[1]);
  const top = commands(await run('docker', '--help'));
  const one = async (name) => {
    const t = await run('docker', ...name.split(' '), '--help');
    const flags = [];
    for (const m of t.matchAll(/^\s+(?:-(\w), )?\s*--([\w-]+)(?: ([\w<>-]+))?(?: {2,}|$)/gm)) flag(flags, m[1], m[2], m[3] ? '=' : '');
    return [/Usage:\s+(.*)/.exec(t)[1], pack(flags)];
  };
  const groups = await all(words('network volume system container image compose'), async (g) => commands(await run('docker', g, '--help')).join(' '));
  const names = [...words('run create ps logs stop kill start restart rm rmi exec inspect history tag login push pull build images stats top version compose'), ...['network ls', 'network create', 'network inspect', 'network connect', 'network disconnect', 'network rm', 'network prune', 'volume ls', 'volume create', 'volume inspect', 'volume rm', 'volume prune', 'system df', 'system prune', 'container ls', 'container prune', 'image ls', 'image rm', 'image prune'], ...words('up down ps logs exec build restart config').map((x) => `compose ${x}`)];
  return { all: [...new Set(top)].join(' '), groups, cmd: await all(names, one) };
};

const kubectl = async () => {
  const read = (t) => { const flags = []; for (const m of t.matchAll(/^\s+(?:-(\w), )?--([\w-]+)=(.*):$/gm)) flag(flags, m[1], m[2], ['dry-run', 'cascade'].includes(m[2]) ? '?' : /^(true|false)$/.test(m[3]) ? '' : '='); return pack(flags); };
  const commands = (t) => [...t.matchAll(/^ {2}([a-z][\w-]*) {2,}\S/gm)].map((m) => m[1]);
  const names = [...words('get describe logs apply create replace delete scale rollout set expose exec run edit patch label taint cordon uncordon drain top port-forward autoscale config explain diff version cluster-info api-resources wait'), 'create job', 'create cronjob', 'create ingress', 'create service', 'create service clusterip', 'create service nodeport', 'create service loadbalancer', 'create service externalname', 'create deployment', 'create configmap', 'create secret', 'create secret generic', 'create secret tls', 'create secret docker-registry', 'create namespace', 'rollout status', 'rollout history', 'rollout undo', 'rollout restart', 'rollout pause', 'rollout resume', 'set image', 'set env', 'set resources', 'set selector', 'config set-context', 'config current-context', 'config view', 'config use-context', 'config get-contexts', 'top pod', 'top node'];
  const texts = await all(names, (n) => run('kubectl', ...n.split(' '), '--help'));
  return { all: commands(await run('kubectl', '--help')).join(' '), global: read(await run('kubectl', 'options')), groups: Object.fromEntries(words('create rollout set config top').map((g) => [g, commands(texts[g]).join(' ')])), cmd: Object.fromEntries(names.map((n) => [n, read(texts[n])])) };
};

const git = async () => {
  await run('git', 'init', '-q');
  const docs = join((await run('git', '--html-path')).trim(), '');
  const one = async (name) => {
    const t = await run('git', name, '-h');
    const flags = [];
    for (const m of t.matchAll(/^ {4}(?:-(\S)(?:, )?)?(?:--(\[no-\])?([\w-]+))?(\[=|=<| [<(]|<)?/gm)) {
      if (!m[1] && !m[3]) continue;
      const kind = m[4] === '[=' ? '?' : m[4] ? '=' : '';
      flag(flags, m[1], m[3], kind);
      if (m[2]) flags.push(`no-${m[3]}`);
      else if (m[3]?.startsWith('no-')) flags.push(m[3].slice(3));
    }
    for (const x of words(await run('git', name, '--git-completion-helper-all'))) if (/^--[\w-]+=?$/.test(x)) { const k = x.slice(2).replace('=', ''); if (!flags.some((y) => y.replace(/[=?]$/, '') === k)) flags.push(x.slice(2)); }
    if (['log', 'diff', 'show', 'blame', 'fetch', 'pull', 'stash'].includes(name)) {
      const html = readFileSync(join(docs, `git-${name}.html`), 'utf8');
      for (const m of html.matchAll(/<dt class="hdlist1">([\s\S]*?)<\/dt>/g)) {
        for (const x of m[1].replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim().split(/,\s+(?=-)/)) {
          const h = /^--?(\[no-\])?([\w-]+)(\[=|=| ?<)?/.exec(x);
          if (!h || flags.some((y) => y.replace(/[=?]$/, '') === h[2])) continue;
          flags.push(h[2] + (h[3] === '[=' || (h[3] && h[2].length > 1 && h[3] !== ' <' && h[3] !== '=') ? '?' : h[3] ? '=' : ''));
          if (h[1]) flags.push(`no-${h[2]}`);
        }
      }
    }
    if (name === 'stash') flags.push('m=', 'message=');
    return [t.slice(t.indexOf('usage:')).split('\n\n')[0].split('\n').slice(0, 12).join('\n').trimEnd(), pack(flags)];
  };
  const names = words('init clone status add commit log show diff branch switch checkout restore reset merge rebase cherry-pick revert stash tag reflog rm mv remote config blame fetch pull push rev-parse');
  return { all: words(await run('git', '--list-cmds=main,others')).filter((x) => /^[a-z][a-z-]*$/.test(x) && !x.includes('--')).join(' '), common: [...(await run('git', 'help')).matchAll(/^ {3}([a-z-]+) {2,}/gm)].map((m) => m[1]).join(' '), cmd: await all(names, one) };
};

const terraform = async () => {
  const one = async (n) => {
    const t = await run('terraform', ...n.split(' '), '-help');
    const flags = [];
    for (const m of t.matchAll(/^ {2}-([a-z][\w-]*)(=(\S+)| ['"]\S+)?/gm)) flags.push(m[1] + (m[2] && !/^(true|false)$/.test(m[3] ?? '') ? '=' : ''));
    return pack(flags);
  };
  const names = [...words('init fmt validate plan apply destroy output show refresh import force-unlock providers version workspace state'), 'state list', 'state show', 'state rm', 'state mv'];
  const help = await run('terraform', '-help');
  const cmd = await all(names, one);
  // Their help says: the same options as plan, or as apply.
  cmd.apply = pack([...words(cmd.apply), ...words(cmd.plan)]);
  cmd.destroy = cmd.apply;
  return { all: [...help.matchAll(/^ {2}([a-z][\w-]*) {2,}/gm)].map((m) => m[1]).join(' '), cmd };
};

const gnu = async () => all(words('ls cat head tail wc sort uniq cut tr grep tee mkdir rmdir touch rm cp mv chmod chown stat du df truncate base64 diff curl sed'), async (n) => {
  const t = await run(n, '--help', ...(n === 'curl' ? ['all'] : []));
  const flags = [];
  for (const m of t.replace(/^( +)-(\w), -(\w)\b/gm, (m, a, b, c) => { flags.push(b); return `${a}-${c}`; }).matchAll(/^ {1,8}(?:-([\w#:])(?:[ =]?([A-Z]{1,}\b|script|<[^>]+>|'?LTYPE'?|\[SUFFIX\]))?(?:, +)?)?(?:--([\w.-]+)(\[=|=| <)?)?/gm)) {
    if (!m[1] && !m[3]) continue;
    flag(flags, m[1], m[3], m[4] === '[=' ? '?' : m[4] || m[2] ? '=' : '');
  }
  return [(/^Usage: (.*)$/m.exec(t)?.[1] ?? '').trim(), pack(flags)];
});

const aws = async () => {
  const data = process.env.AWS_DATA ?? 'C:/Program Files/Amazon/AWSCLIV2/awscli/botocore/data';
  const kebab = (s) => s.replace(/(.)([A-Z][a-z]+)/g, '$1-$2').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  const ops = {};
  for (const s of words('iam s3 ec2 elbv2 autoscaling cloudwatch lambda logs rds sts')) {
    const v = readdirSync(join(data, s)).sort().pop();
    ops[s === 's3' ? 's3api' : s] = Object.keys(JSON.parse(readFileSync(join(data, s, v, 'service-2.json'), 'utf8')).operations).map((x) => kebab(x)).sort().join(' ');
  }
  ops.s3 = 'ls website cp mv rm sync mb rb presign';
  // The names that --filters accepts, from the documentation of each operation.
  const ec2 = JSON.parse(readFileSync(join(data, 'ec2', readdirSync(join(data, 'ec2')).sort().pop(), 'service-2.json'), 'utf8'));
  const filters = Object.fromEntries(words('Instances SecurityGroups Vpcs Subnets InternetGateways RouteTables Images').map((x) => [kebab(`Describe${x}`), [...ec2.shapes[ec2.operations[`Describe${x}`].input.shape].members.Filters.documentation.matchAll(/<li>\s*<p>\s*<code>([\w.-]+)<\/code>/g)].map((m) => m[1]).join(' ')]));
  return { all: [...new Set([...readdirSync(data).filter((x) => !x.includes('.')), 's3api', 'configure', 'login', 'configservice', 'deploy', 'history', 'opsworks-cm', 'cli-dev', 'ddb', 'help'])].sort().join(' '), ops, filters };
};

const parts = Object.fromEntries(await Promise.all(Object.entries({ docker, kubectl, git, terraform, gnu, aws }).map(async ([k, f]) => [k, await f()])));
const body = Object.entries(parts).map(([k, v]) => `export const ${k.toUpperCase()} = ${JSON.stringify(v, null, 1)};`).join('\n');
writeFileSync(new URL('../public/js/sim/real.js', import.meta.url), `// Written by scripts/real-tools.mjs from the real tools. Do not edit.\n${body}\n`);
console.log(Object.entries(parts).map(([k, v]) => `${k}: ${JSON.stringify(v).length}`).join(', '));
