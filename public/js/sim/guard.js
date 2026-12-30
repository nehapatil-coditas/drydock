// Stands in front of the simulated tools and refuses what the real ones refuse: unknown commands, unknown options, missing arguments.
// The lists come from the real tools (scripts/real-tools.mjs) and the messages are theirs, word for word.
// What exists in reality but not here is said openly, with the word "simulator:" in front. So nobody mistakes one for the other.
import { DOCKER, KUBECTL, GIT, TERRAFORM, GNU, AWS } from './real.js';

const list = (s) => s.split(' ').filter(Boolean);
const cache = new Map();
// 'name= all color?' -> Map { name: '=', all: '', color: '?' }
function options(text) {
  if (!cache.has(text)) cache.set(text, new Map(list(text).map((x) => { const k = x.length > 1 ? x.replace(/[=?]$/, '') : x; return [k, x.slice(k.length)]; })));
  return cache.get(text);
}
const bad = (err, code = 1) => ({ out: '', err: `${err}\n`, code });
export const absent = (what) => `simulator: "${what}" is real, but this site does not simulate it.`;
const none = (what) => bad(absent(what));
const names = (o) => [...o].filter(([k]) => !k.startsWith('no-')).map(([k, v]) => `${k.length > 1 ? '--' : '-'}${k}${v ? (v === '?' ? '[=VALUE]' : k.length > 1 ? '=VALUE' : ' VALUE') : ''}`);
const help = (usage, o) => ({ out: `${usage}\n\nOptions:\n  ${names(o).join('\n  ')}\n\nThe real --help also explains every option.\n`, err: '', code: 0 });

// Reads options the way the real parsers do. Returns the other words, and the first problem.
function scan(args, o, { stop = false, abbrev = false, digits = false } = {}) {
  const rest = [];
  const used = new Set();
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--') { rest.push(...args.slice(i + 1)); break; }
    if (a[0] !== '-' || a === '-') { if (stop) { rest.push(...args.slice(i)); break; } rest.push(a); continue; }
    if (digits && /^-\d+$/.test(a)) continue;
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      let k = a.slice(2, eq < 0 ? undefined : eq);
      if (abbrev && !o.has(k)) { const hit = [...o.keys()].filter((x) => x.length > 1 && x.startsWith(k)); if (hit.length === 1) k = hit[0]; }
      if (!o.has(k) || k.length < 2) return { rest, used, bad: { long: k, text: a } };
      used.add(k);
      if (o.get(k) === '=' && eq < 0 && ++i >= args.length) return { rest, used, bad: { needs: k } };
      continue;
    }
    for (let j = 1; j < a.length; j++) {
      const k = a[j];
      if (!o.has(k)) return { rest, used, bad: { short: k, text: a } };
      used.add(k);
      if (o.get(k) === '?') break;
      if (o.get(k) === '=') { if (j === a.length - 1 && ++i >= args.length) return { rest, used, bad: { needs: k, text: a } }; break; }
    }
  }
  return { rest, used };
}
// Docker and kubectl are written with the same library, so their problems sound the same.
const pflag = (b) => (b.long != null ? `unknown flag: --${b.long}` : b.short ? `unknown shorthand flag: '${b.short}' in ${b.text}` : b.needs.length > 1 ? `flag needs an argument: --${b.needs}` : `flag needs an argument: '${b.needs}' in ${b.text}`);
const wantsHelp = (args) => { const end = args.indexOf('--'); return (end < 0 ? args : args.slice(0, end)).includes('--help'); };

// ---- Docker

const COUNT = { run: [1], create: [1], start: [1], stop: [1], restart: [1], kill: [1], rm: [1], rmi: [1], exec: [2], 'compose exec': [2], inspect: [1], logs: [1, 1], pull: [1, 1], push: [1, 1], tag: [2, 2], history: [1, 1], build: [1, 1], ps: [0, 0], images: [0, 1], top: [1], login: [0, 1], 'network ls': [0, 0], 'network create': [1, 1], 'network inspect': [1], 'network connect': [2, 2], 'network disconnect': [2, 2], 'network rm': [1], 'volume ls': [0, 0], 'volume create': [0, 1], 'volume inspect': [1], 'volume rm': [1], 'system df': [0, 0], 'system prune': [0, 0] };
const many = (n) => `${n} argument${n === 1 ? '' : 's'}`;
function docker(args) {
  const [cmd] = args;
  if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '--version' || cmd === '-v') return null;
  if (cmd[0] === '-' && cmd.length > 1) return bad(`${pflag(cmd.startsWith('--') ? { long: cmd.slice(2).split('=')[0] } : { short: cmd[1], text: cmd })}\n\nUsage:  docker [OPTIONS] COMMAND [ARG...]\n\nRun 'docker --help' for more information`, 125);
  if (!list(DOCKER.all).includes(cmd)) return bad(`docker: unknown command: docker ${cmd}\n\nRun 'docker --help' for more information`);
  let path = cmd;
  let rest = args.slice(1);
  let shown = cmd;
  if (cmd === 'compose') {
    const s = scan(rest, options(DOCKER.cmd.compose[1]), { stop: true });
    if (s.bad && s.bad.long !== 'help') return bad(pflag(s.bad));
    const [verb] = s.rest;
    if (!verb || verb === '--help') return { ...bad(''), err: '', out: `Usage:  docker compose [OPTIONS] COMMAND\n\nCommands:\n  ${list(DOCKER.groups.compose).join('\n  ')}\n`, code: 0 };
    if (!list(DOCKER.groups.compose).includes(verb)) return bad(`unknown docker command: "compose ${verb}"`);
    path = shown = `compose ${verb}`;
    rest = s.rest.slice(1);
  } else if (DOCKER.groups[cmd]) {
    const [verb] = rest;
    if (!verb || verb === '--help') return { out: `Usage:  docker ${cmd} COMMAND\n\nCommands:\n  ${list(DOCKER.groups[cmd]).join('\n  ')}\n\nRun 'docker ${cmd} COMMAND --help' for more information on a command.\n`, err: '', code: 0 };
    if (!list(DOCKER.groups[cmd]).includes(verb)) return bad(`docker: unknown command: docker ${cmd} ${verb}\n\nUsage:  docker ${cmd}${cmd === 'network' ? '' : ' COMMAND'}\n\nRun 'docker ${cmd} --help' for more information`);
    shown = `${cmd} ${verb}`;
    path = DOCKER.cmd[shown] ? shown : { 'container ls': 'ps', 'image ls': 'images', 'image rm': 'rmi' }[shown] ?? verb;
    rest = rest.slice(1);
  }
  const real = DOCKER.cmd[path];
  if (!real) return none(`docker ${shown}`);
  const o = options(real[1]);
  if (path === 'run' || path === 'create') { o.set('net', '='); o.set('net-alias', '='); } // older names, which --help does not list
  const stop = ['run', 'create', 'exec', 'compose exec'].includes(path);
  const buildx = path === 'build' ? 'buildx build' : shown;
  const usage = path === shown ? real[0].replace('docker build ', 'docker buildx build ') : real[0].replace(`docker ${path}`, `docker ${shown}`);
  const s = scan(rest, o, { stop });
  if (s.bad?.long === 'help') return help(`Usage:  ${usage}`, o);
  if (s.bad) return cmd === 'compose' ? bad(pflag(s.bad)) : bad(`${path === 'build' ? 'ERROR: ' : ''}${pflag(s.bad)}\n\nUsage:  ${usage}\n\nRun 'docker ${buildx} --help' for more information`, path === 'build' ? 1 : 125);
  const [min, max] = COUNT[path] ?? [0];
  const n = s.rest.length;
  if (n >= min && n <= (max ?? Infinity)) return null;
  const text = max === 0 ? 'accepts no arguments' : max === min ? `requires ${many(min)}` : n < min ? `requires at least ${many(min)}` : `requires at most ${many(max)}`;
  return bad(`${path === 'build' ? 'ERROR: ' : ''}docker: 'docker ${buildx}' ${text}\n\nUsage:  ${usage}\n\n${/at least|at most/.test(text) ? 'See' : 'Run'} 'docker ${buildx} --help' for more information`);
}

// ---- kubectl

export function distance(a, b, [swap, sub, ins, del] = [1, 1, 1, 1]) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (__, j) => (i ? (j ? 0 : i * del) : j * ins)));
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : sub), d[i - 1][j] + del, d[i][j - 1] + ins);
      if (i > 1 && j > 1 && a[i - 2] === b[j - 1] && a[i - 1] === b[j - 2]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + swap);
    }
  }
  return d[a.length][b.length];
}
const NEED = "error: You must provide one or more resources by argument or filename.\nExample resource specifications include:\n   '-f rsrc.yaml'\n   '--filename=rsrc.json'\n   '<resource> <name>'\n   '<resource>'";
const NO_SELECTOR = 'error: one or more resources must be specified as <resource> <name> or <resource>/<name>';
const see = (p) => `\nSee 'kubectl ${p} -h' for help and examples`;
const CREATE_SERVICE = 'Create a service using a specified subcommand.\n\nAliases:\nservice, svc\n\nAvailable Commands:\n  clusterip      Create a ClusterIP service\n  externalname   Create an ExternalName service\n  loadbalancer   Create a LoadBalancer service\n  nodeport       Create a NodePort service\n\nUsage:\n  kubectl create service [flags] [options]\n\nUse "kubectl create service <command> --help" for more information about a given command.\nUse "kubectl options" for a list of global command-line options (applies to all commands).';
function kubectl(args) {
  const first = scan(args, options(`${KUBECTL.global} help h`), { stop: true });
  if (first.bad) return bad(`error: ${pflag(first.bad)}\nSee 'kubectl --help' for usage.`);
  const [verb] = first.rest;
  if (!verb || verb === 'help' || first.used.has('help')) return { out: `kubectl controls the Kubernetes cluster manager.\n\nCommands:\n  ${list(KUBECTL.all).join('\n  ')}\n\nUsage:\n  kubectl [flags] [options]\n`, err: '', code: 0 };
  if (!list(KUBECTL.all).includes(verb)) {
    const like = list(KUBECTL.all).filter((x) => distance(verb, x, [2, 1, 1, 1]) <= 2 || x.startsWith(verb)).sort();
    return bad(`error: unknown command "${verb}" for "kubectl"${like.length ? `\n\nDid you mean this?\n${like.map((x) => `\t${x}`).join('\n')}` : ''}`);
  }
  let rest = args.slice(args.indexOf(verb) + 1);
  let path = verb;
  const group = KUBECTL.groups[verb];
  const word = rest.find((a) => a[0] !== '-');
  if (group && word && !(verb === 'create' && rest.some((a) => /^(-f|--filename)/.test(a)))) {
    const alias = { deploy: 'deployment', cm: 'configmap', ns: 'namespace', pods: 'pod', po: 'pod', nodes: 'node', no: 'node', svc: 'service' }[word] ?? word;
    if (!list(group).includes(alias)) return bad(verb === 'create' ? `error: Unexpected args: [${rest.filter((a) => a[0] !== '-').join(' ')}]${see('create')}` : `error: unknown command "${word}"${see(verb)}`);
    path = `${verb} ${alias}`;
    const at = rest.indexOf(word);
    rest = [...rest.slice(0, at), ...rest.slice(at + 1)];
    if (alias === 'service') {
      const type = rest.find((a) => a[0] !== '-');
      if (!type) return bad(CREATE_SERVICE, 1);
      if (!['clusterip', 'externalname', 'loadbalancer', 'nodeport'].includes(type)) return bad(`error: unknown command "${type}"${see('create service')}`);
      path += ` ${type}`;
      const k = rest.indexOf(type);
      rest = [...rest.slice(0, k), ...rest.slice(k + 1)];
    }
    if (alias === 'secret') {
      const type = rest.find((a) => a[0] !== '-');
      if (!type) return bad(`Create a secret with specified type.\n\n A docker-registry type secret is for accessing a container registry.\n\n A generic type secret indicate an Opaque secret type.\n\n A tls type secret holds TLS certificate and its associated key.\n\nAvailable Commands:\n  docker-registry   Create a secret for use with a Docker registry\n  generic           Create a secret from a local file, directory, or literal value\n  tls               Create a TLS secret\n\nUsage:\n  kubectl create secret (docker-registry | generic | tls) [options]\n\nUse "kubectl create secret <command> --help" for more information about a given command.\nUse "kubectl options" for a list of global command-line options (applies to all commands).`, 1);
      if (!['generic', 'tls', 'docker-registry'].includes(type)) return bad(`error: unknown command "${type}"${see('create secret')}`);
      path += ` ${type}`;
      const k = rest.indexOf(type);
      rest = [...rest.slice(0, k), ...rest.slice(k + 1)];
    }
  }
  if (KUBECTL.cmd[path] == null) return none(`kubectl ${path}`);
  const o = options(`${KUBECTL.cmd[path]} ${KUBECTL.global} help h`);
  const dd = rest.indexOf('--');
  const s = scan(dd < 0 ? rest : rest.slice(0, dd), o);
  const tail = dd < 0 ? [] : rest.slice(dd + 1);
  if (s.used.has('help') || s.used.has('h')) return help(`Usage:\n  kubectl ${path} [flags] [options]`, options(KUBECTL.cmd[path]));
  if (s.bad) return bad(`error: ${pflag(s.bad)}\nSee 'kubectl ${path} --help' for usage.`);
  const has = (...x) => x.some((k) => s.used.has(k));
  const n = s.rest.length;
  const file = has('f', 'filename', 'k', 'kustomize');
  const flags = (...x) => { const gone = x.filter((k) => !has(k)); return gone.length ? `error: required flag(s) "${gone.join('", "')}" not set` : null; };
  const one = () => (n === 1 ? null : `error: exactly one NAME is required, got ${n}${see(path)}`);
  const rule = {
    get: () => (n || file || has('raw') ? null : `You must specify the type of resource to get. Use "kubectl api-resources" for a complete list of supported resources.\n\nerror: Required resource not specified.\nUse "kubectl explain <resource>" for a detailed description of that resource (e.g. kubectl explain pods).${see('get')}`),
    describe: () => (n || file ? null : 'error: You must specify the type of resource to describe. Use "kubectl api-resources" for a complete list of supported resources.'),
    explain: () => (n ? null : 'error: You must specify the type of resource to explain. Use "kubectl api-resources" for a complete list of supported resources.'),
    logs: () => (n || has('l', 'selector') ? null : `error: expected 'logs [-f] [-p] (POD | TYPE/NAME) [-c CONTAINER]'.\nPOD or TYPE/NAME is a required argument for the logs command${see('logs')}`),
    delete: () => (n || file ? null : NEED),
    edit: () => (n || file ? null : NEED),
    expose: () => (n || file ? null : NEED),
    apply: () => (file ? null : 'error: must specify one of -f and -k'),
    diff: () => (file ? null : 'error: must specify one of -f and -k'),
    replace: () => (file ? null : 'error: must specify one of -f and -k'),
    create: () => (file ? null : 'error: must specify one of -f and -k'),
    scale: () => flags('replicas') ?? (n || file ? null : NEED),
    autoscale: () => flags('max') ?? (n || file ? null : NEED),
    run: () => flags('image') ?? (n ? null : `error: NAME is required for run${see('run')}`),
    'create deployment': () => flags('image') ?? one(),
    'create configmap': one, 'create namespace': one, 'create secret generic': one, 'create job': one, 'create ingress': one,
    'create cronjob': () => flags('image', 'schedule') ?? one(),
    'create service clusterip': one, 'create service nodeport': one, 'create service loadbalancer': one,
    'set image': () => (n || file ? null : NEED), 'set env': () => (n || file ? null : 'error: one or more resources must be specified as <resource> <name> or <resource>/<name>'), 'set resources': () => (n || file ? null : NEED), 'set selector': () => (n > 1 ? null : NO_SELECTOR),
    exec: () => (!n && !file ? 'error: pod, type/name or --filename must be specified' : tail.length ? null : n > 1 ? `error: exec [POD] [COMMAND] is not supported anymore. Use exec [POD] -- [COMMAND] instead${see('exec')}` : 'error: you must specify at least one command for the container'),
    patch: () => (has('p', 'patch', 'patch-file') ? (n || file ? null : NEED) : 'error: must specify --patch or --patch-file containing the contents of the patch'),
    label: () => (n > 1 || file ? (n > 2 || s.rest[0].includes('/') || file || has('list') ? null : 'error: at least one label update is required') : 'error: one or more resources must be specified as <resource> <name> or <resource>/<name>'),
    'port-forward': () => (n > 1 ? null : `error: TYPE/NAME and list of ports are required for port-forward${see('port-forward')}`),
  };
  const nothing = 'error: one or more resources must be specified as <resource> <name> or <resource>/<name>';
  rule.taint = () => (!n ? nothing : n < 3 ? 'error: at least one taint update is required' : null);
  for (const v of ['cordon', 'uncordon', 'drain']) rule[v] = () => (n || has('l', 'selector') ? null : `error: USAGE: ${v} NODE [flags]${see(v)}`);
  for (const v of ['status', 'history', 'undo', 'restart', 'pause', 'resume']) rule[`rollout ${v}`] = () => (n || file ? null : 'error: required resource not specified');
  for (const v of ['rollout', 'set', 'config', 'top']) rule[v] = () => `Available Commands:\n  ${list(KUBECTL.groups[v]).join('\n  ')}\n\nUsage:\n  kubectl ${v} SUBCOMMAND [options]`;
  const text = rule[path]?.();
  return text ? bad(text) : null;
}

// ---- Git

const LOOSE = new Set(['config', 'remote', 'rev-parse', 'reflog']); // their options depend on a second word
function git(args) {
  const [cmd, ...rest] = args;
  if (cmd === '-C') return args.length > 2 ? git(args.slice(2)) : null;
  if (!cmd || ['help', '--help', '-h', '--version', '-v', 'version'].includes(cmd)) return null;
  if (cmd[0] === '-') return ['--no-pager', '-c', '-p', '--git-dir', '--work-tree'].includes(cmd.split('=')[0]) ? none(`git ${cmd}`) : bad(`unknown option: ${cmd}\nusage: git [-v | --version] [-h | --help] [-C <path>] [-c <name>=<value>]\n           [--exec-path[=<path>]] [--html-path] [--man-path] [--info-path]\n           [-p | --paginate | -P | --no-pager] [--no-replace-objects] [--no-lazy-fetch]\n           [--no-optional-locks] [--no-advice] [--bare] [--git-dir=<path>]\n           [--work-tree=<path>] [--namespace=<name>] [--config-env=<name>=<envvar>]\n           <command> [<args>]`, 129);
  if (!list(GIT.all).includes(cmd)) {
    // Git counts a swapped pair of letters as nothing, an extra letter as one, a wrong one as two and a missing one as three.
    const near = list(GIT.all).map((x) => [list(GIT.common).includes(x) && x.startsWith(cmd) ? 0 : distance(cmd, x, [0, 2, 1, 3]) + 1, x]).sort((a, b) => a[0] - b[0] || (a[1] < b[1] ? -1 : 1));
    const at = near.find((x) => x[0])[0];
    const like = near.filter((x) => x[0] === 0 || x[0] === at);
    return bad(`git: '${cmd}' is not a git command. See 'git --help'.${at < 7 ? `\n\nThe most similar command${like.length > 1 ? 's are' : ' is'}\n${like.map((x) => `\t${x[1]}`).join('\n')}` : ''}`);
  }
  const real = GIT.cmd[cmd];
  if (!real) return none(`git ${cmd}`);
  const [usage, flags] = real;
  if (rest[0] === '-h' || rest[0] === '--help') return help(usage, options(flags));
  if (cmd === 'remote' && rest[0] === 'add' && rest.slice(1).filter((a) => a[0] !== '-').length !== 2) return bad('usage: git remote add [<options>] <name> <url>', 129);
  if (LOOSE.has(cmd)) return null;
  const o = options(flags);
  if (cmd === 'diff') o.set('staged', ''); // the other name of --cached, which the usage text does not list
  const s = scan(rest, o, { abbrev: true, digits: true });
  if (!s.bad) return null;
  const { long, short, needs } = s.bad;
  if (needs) return bad(needs.length > 1 ? `error: option \`${needs}' requires a value` : `error: switch \`${needs}' requires a value`, 129);
  if (cmd === 'log' || cmd === 'show') return { late: true, ...bad(`fatal: unrecognized argument: ${s.bad.text}`, 128) };
  if (cmd === 'diff') return { late: true, ...bad(`error: invalid option: ${s.bad.text}\n${usage}`, 129) };
  return { late: !['init', 'clone'].includes(cmd), ...bad(`error: unknown ${long != null ? `option \`${long}` : `switch \`${short}`}'\n${usage}`, 129) };
}

// ---- Terraform

export const box = (kind, title, text = '') => `╷\n${`${kind}: ${title}`.split('\n').map((l) => `│ ${l}`).join('\n')}\n│ \n${text ? `${text.split('\n').map((l) => `│ ${l}`).join('\n')}\n` : ''}╵`;
function terraform(args) {
  const [cmd, ...given] = args;
  if (!cmd || /^--?(help|h)$/.test(cmd)) return { out: `Usage: terraform [global options] <subcommand> [args]\n\nThe available commands for execution are listed below.\n\n  ${list(TERRAFORM.all).join('\n  ')}\n`, err: '', code: cmd ? 0 : 127 };
  if (/^--?version$/.test(cmd) || cmd === '-v') return null;
  if (!list(TERRAFORM.all).includes(cmd)) {
    const like = list(TERRAFORM.all).find((x) => distance(cmd, x, [2, 1, 1, 1]) < 3);
    return bad(`Terraform has no command named "${cmd}".${like ? ` Did you mean "${like}"?` : ''}\n\nTo see all of Terraform's top-level commands, run:\n  terraform -help\n`);
  }
  let path = cmd;
  let rest = given;
  if (cmd === 'state' && !/^--?help$/.test(rest[0] ?? '')) {
    if (!['list', 'show', 'rm', 'mv'].includes(rest[0])) return ['identities', 'pull', 'push', 'replace-provider'].includes(rest[0]) ? none(`terraform state ${rest[0]}`) : bad('Usage: terraform [global options] state <subcommand> [options] [args]\n\n  This command has subcommands for advanced state management.\n\nSubcommands:\n    list\n    mv\n    pull\n    push\n    replace-provider\n    rm\n    show');
    path = `state ${rest[0]}`;
    rest = rest.slice(1);
  }
  if (TERRAFORM.cmd[path] == null) return none(`terraform ${path}`);
  const o = options(TERRAFORM.cmd[path]);
  if (rest.some((a) => /^--?(help|h)$/.test(a))) return { out: `Usage: terraform [global options] ${path} [options]\n\nOptions:\n  ${[...o].map(([k, v]) => `-${k}${v ? '=VALUE' : ''}`).join('\n  ')}\n`, err: '', code: 0 };
  const words = [];
  for (let i = 0; i < rest.length; i++) {
    const m = /^--?([^=]+)(=.*)?$/.exec(rest[i]);
    if (!m || rest[i][0] !== '-') { words.push(rest[i]); continue; }
    const text = !o.has(m[1]) ? `flag provided but not defined: -${m[1]}` : o.get(m[1]) === '=' && !m[2] && ++i >= rest.length ? `flag needs an argument: -${m[1]}` : null;
    if (text) return bad(box('Error', 'Failed to parse command-line flags', text) + (['plan', 'apply', 'destroy', 'refresh'].includes(cmd) ? `\n\nFor more help on using this command, run:\n  terraform ${cmd} -help` : ''));
  }
  const use = (t, u) => bad(`${t}\nUsage: terraform [global options] ${u}`);
  if (path === 'state show' && words.length !== 1) return use('Exactly one argument expected.', 'state show [options] ADDRESS');
  if (path === 'state rm' && !words.length) return use('At least one address is required.\n', 'state rm [options] ADDRESS...');
  if (path === 'state mv' && words.length !== 2) return use('Exactly two arguments expected.\n', 'state mv [options] SOURCE DESTINATION');
  if (path === 'import' && words.length !== 2) return use('The import command expects two arguments.', 'import [options] ADDR ID');
  if (path === 'force-unlock' && words.length !== 1) return use('Expected a single argument: LOCK_ID', 'force-unlock LOCK_ID');
  if (['plan', 'apply', 'destroy', 'refresh'].includes(path) && words.length && path !== 'apply') return bad(box('Error', 'Too many command line arguments', 'To specify a working directory for the plan, use the global -chdir flag.'));
  return null;
}

// ---- the small Linux tools

const TWO = new Set(['ls', 'grep', 'egrep', 'sort', 'diff', 'curl']); // these end with 2, the others with 1
function gnu(name, args) {
  const real = GNU[name === 'egrep' ? 'grep' : name];
  const o = options(real[1]);
  const code = TWO.has(name) ? 2 : 1;
  if (args.includes('--help') && name !== 'curl') return help(`Usage: ${real[0]}`, o);
  const more = name === 'curl' ? "\ncurl: try 'curl --help' or 'curl --manual' for more information" : `${name === 'grep' ? '\nUsage: grep [OPTION]... PATTERNS [FILE]...' : ''}\n${name === 'diff' ? 'diff: ' : ''}Try '${name} --help' for more information.`;
  const s = scan(name === 'chmod' ? args.filter((a) => !/^-[rwxXst]+$/.test(a)) : args, o, { abbrev: true, digits: true });
  if (s.bad) {
    const { long, short, needs, text } = s.bad;
    if (name === 'curl') return bad(`curl: option ${needs ? `${needs.length > 1 ? `--${needs}` : text}: requires parameter` : `${text}: is unknown`}${more}`, 2);
    return bad(`${name}: ${needs ? (needs.length > 1 ? `option '--${needs}' requires an argument` : `option requires an argument -- '${needs}'`) : long != null ? `unrecognized option '${text}'` : `invalid option -- '${short}'`}${more}`, code);
  }
  const n = s.rest.length;
  const say = (t, c = code) => bad(`${name}: ${t}${more}`, c);
  if (name === 'curl') return n || s.used.has('url') ? null : bad(more.trim(), 2);
  if (['mkdir', 'rmdir', 'stat'].includes(name) && !n) return say('missing operand');
  if (name === 'rm' && !n && !s.used.has('f') && !s.used.has('force')) return say('missing operand');
  if (name === 'touch' && !n) return say('missing file operand');
  if (name === 'truncate' && !s.used.has('s') && !s.used.has('size')) return say("you must specify either ‘--size’ or ‘--reference’");
  if (['cp', 'mv'].includes(name) && n < 2) return say(n ? `missing destination file operand after '${s.rest[0]}'` : 'missing file operand');
  if (['chmod', 'chown'].includes(name)) { const w = name === 'chmod' ? args.filter((a) => a[0] !== '-' || /^-[rwxXst]+$/.test(a)) : s.rest; if (w.length < 2) return say(w.length ? `missing operand after ‘${w[0]}’` : 'missing operand'); }
  if (name === 'diff' && n < 2) return say(`missing operand after ‘${s.rest[0] ?? 'diff'}’`);
  if (name === 'tr' && !n) return say('missing operand');
  if (name === 'tr' && n < 2 && !['d', 's', 'delete', 'squeeze-repeats'].some((k) => s.used.has(k))) return bad(`tr: missing operand after ‘${s.rest[0]}’\nTwo strings must be given when translating.\nTry 'tr --help' for more information.`);
  if (name === 'cut' && !['b', 'c', 'f', 'bytes', 'characters', 'fields'].some((k) => s.used.has(k))) return say('you must specify a list of bytes, characters, or fields');
  if (name.endsWith('grep') && !n && !['e', 'f', 'regexp', 'file'].some((k) => s.used.has(k))) return bad(`Usage: grep [OPTION]... PATTERNS [FILE]...\nTry 'grep --help' for more information.`, 2);
  if (name === 'sed' && !n && !s.used.has('e') && !s.used.has('f')) return bad(`Usage: ${real[0]}`);
  return null;
}

// Real programs of a normal Linux computer that this site has no copy of.
const PROGRAMS = new Set(list('apt apt-get apt-cache dpkg yum dnf rpm apk snap brew ssh scp sftp rsync ssh-keygen ssh-add tar gzip gunzip zcat bzip2 xz unzip make cmake gcc cc g++ python python3 pip pip3 go cargo rustc java javac mvn gradle php perl ruby helm minikube kind k3s k9s stern podman buildah skopeo ansible ansible-playbook ansible-galaxy vagrant packer crontab at useradd adduser userdel usermod passwd groupadd groups chgrp who w last su mount umount fdisk lsblk blkid mkfs ip ifconfig route traceroute dig nslookup host nc ncat telnet openssl iptables ufw jq yq watch screen tmux nohup bg fg jobs alias unalias type read wait ln readlink realpath seq bc expr cal dmesg vmstat iostat strace time timeout column paste join split nl rev od xxd hexdump md5sum sha256sum logger getent mysql psql redis-cli mongosh sqlite3 code emacs locate fgrep zgrep tcpdump nmap reboot shutdown halt poweroff gcloud az eksctl kustomize argocd flux istioctl kubectx kubens trivy terragrunt tflint vault consul nomad pulumi umask ulimit declare local eval exec trap shift let pushd popd mktemp install sysctl hostnamectl timedatectl visudo yarn pnpm deno bun'));
export const noCommand = (name, shell = 'bash') => (PROGRAMS.has(name) ? { ...none(name), code: 127 } : bad(`${shell}: ${name}: ${shell === 'sh' ? 'not found' : 'command not found'}`, 127));

export function guard(name, args) {
  if (name === 'docker') return docker(args);
  if (name === 'docker-compose') return docker(['compose', ...args]);
  if (name === 'kubectl' || name === 'k') return kubectl(args);
  if (name === 'git') return git(args);
  if (['terraform', 'tf', 'tofu'].includes(name)) return terraform(args);
  if (Object.hasOwn(GNU, name) || name === 'egrep') return gnu(name, args);
  return null;
}

// ---- AWS: its own parser checks the options. This only answers for unknown names.

function ratio(a, b) { // the comparison that Python, and so the AWS CLI, uses
  const same = (x, y) => { let best = [0, 0, 0]; for (let i = 0; i < x.length; i++) for (let j = 0; j < y.length; j++) { let k = 0; while (x[i + k] && x[i + k] === y[j + k]) k++; if (k > best[0]) best = [k, i, j]; } const [k, i, j] = best; return k ? k + same(x.slice(0, i), y.slice(0, j)) + same(x.slice(i + k), y.slice(j + k)) : 0; };
  return (2 * same(a, b)) / (a.length + b.length);
}
export const awsUsage = (m) => `\naws: [ERROR]: ${m}\n\nusage: aws [options] <command> <subcommand> [<subcommand> ...] [parameters]\nTo see help text, you can run:\n\n  aws help\n  aws <command> help\n  aws <command> <subcommand> help\n`;
// The error for a service or an operation that is not simulated. Null when the name is simulated.
export function awsName(words, svc, cmd) {
  const what = svc && !Object.hasOwn(words, svc) ? 'command' : svc === 's3' ? 'subcommand' : 'operation';
  if (!svc) return awsUsage('the following arguments are required: command');
  const known = what === 'command' ? list(AWS.all) : list(AWS.ops[svc] ?? '');
  const given = what === 'command' ? svc : cmd;
  if (given == null) return awsUsage(`the following arguments are required: ${what}`);
  if (what !== 'command' && words[svc].includes(cmd)) return null;
  if (known.includes(given)) return absent(`aws ${what === 'command' ? svc : `${svc} ${cmd}`}`);
  const like = known.map((x) => [ratio(x, given), x]).filter((x) => x[0] >= 0.8).sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? 1 : -1)).slice(0, 3);
  return awsUsage(`argument ${what}: Found invalid choice '${given}'\n${like.length ? `\nMaybe you meant:\n\n${like.map((x) => `  * ${x[1]}`).join('\n')}` : ''}`);
}
