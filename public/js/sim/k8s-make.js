// What kubectl create, run and expose make: the objects, and how --dry-run -o yaml and -o json print them.
import { CmdError } from './vfs.js';
import { toYaml } from './manifest.js';

const fail = (m) => { const e = new CmdError(m, 1); e.raw = true; throw e; };
const first = (image) => image.split('/').pop().split(':')[0].split('@')[0];

export const deployment = (name, image, port, replicas = 1) => ({ kind: 'Deployment', apiVersion: 'apps/v1', metadata: { name, labels: { app: name } }, spec: { replicas, selector: { matchLabels: { app: name } }, template: { metadata: { labels: { app: name } }, spec: { containers: [{ name: first(image), image, ...(port ? { ports: [{ containerPort: port }] } : {}) }] } } } });

const once = (name, image, command, restartPolicy) => ({ template: { spec: { containers: [{ name, image, ...(command.length ? { command } : {}) }], restartPolicy } } });
export const job = (name, image, command) => ({ kind: 'Job', apiVersion: 'batch/v1', metadata: { name }, spec: once(name, image, command, 'Never') });
export const cronjob = (name, image, schedule, command, restart) => ({ kind: 'CronJob', apiVersion: 'batch/v1', metadata: { name }, spec: { schedule, jobTemplate: { metadata: { name }, spec: once(name, image, command, restart ?? 'OnFailure') } } });

export function service(type, name, tcp, nodePort) {
  if (!tcp?.length) fail('error: at least one tcp port specifier must be provided');
  const ports = tcp.flatMap((x) => String(x).split(',')).map((x) => {
    const [a, b] = x.split(':');
    const n = (v) => { if (!/^\d+$/.test(v) || v < 1 || v > 65535) fail(`error: strconv.Atoi: parsing "${v}": invalid syntax`); return Number(v); };
    return { name: b ? `${a}-${b}` : a, protocol: 'TCP', port: n(a), targetPort: b && /\D/.test(b) ? b : n(b ?? a), ...(nodePort ? { nodePort: Number(nodePort) } : {}) };
  });
  return { kind: 'Service', apiVersion: 'v1', metadata: { name, labels: { app: name } }, spec: { ports, selector: { app: name }, type } };
}

const backend = (s) => { const [name, port] = s.split(':'); return { service: { name, port: /^\d+$/.test(port) ? { number: Number(port) } : { name: port } } }; };
export function ingress(name, rules, { className, fallback } = {}) {
  if (!rules?.length && !fallback) fail('error: not enough information provided: every ingress has to either specify a default-backend (which catches all traffic) or a list of rules (which catch specific paths)');
  const hosts = new Map();
  for (const r of rules ?? []) {
    const m = /^([^/=]*)(\/[^=]*)=([\w.-]+:[\w-]+)(,tls.*)?$/.exec(r) ?? fail(`error: rule ${r} is invalid and should be in format host/path=svcname:svcport[,tls[=secret]]`);
    const wide = m[2].endsWith('*');
    if (!hosts.has(m[1])) hosts.set(m[1], []);
    hosts.get(m[1]).push({ path: wide ? m[2].slice(0, -1) : m[2], pathType: wide ? 'Prefix' : 'Exact', backend: backend(m[3]) });
  }
  return { kind: 'Ingress', apiVersion: 'networking.k8s.io/v1', metadata: { name }, spec: { ...(className ? { ingressClassName: className } : {}), ...(fallback ? { defaultBackend: backend(fallback) } : {}), ...(hosts.size ? { rules: [...hosts].map(([host, paths]) => ({ ...(host ? { host } : {}), http: { paths } })) } : {}) } };
}

export function pod(name, image, { labels, port, args, command, restart, env }) {
  const c = { name, image, ...(command?.length ? { command } : {}), ...(args?.length ? { args } : {}), ...(port ? { ports: [{ containerPort: port }] } : {}), ...(env?.length ? { env } : {}) };
  return { kind: 'Pod', apiVersion: 'v1', metadata: { name, labels: labels ?? { run: name } }, spec: { containers: [c], ...(restart ? { restartPolicy: restart } : {}) } };
}

// kubectl prints the empty fields of its objects as well.
function printed(o) {
  o = structuredClone(o);
  const pods = (s, more) => { s.containers = s.containers.map((c) => ({ ...c, resources: c.resources ?? {} })); Object.assign(s, more); };
  const t = o.spec?.template ?? o.spec?.jobTemplate?.spec?.template;
  if (o.kind === 'Pod') pods(o.spec, { restartPolicy: o.spec.restartPolicy ?? 'Always', dnsPolicy: 'ClusterFirst' });
  if (t) { t.metadata ??= {}; pods(t.spec); }
  if (o.kind === 'Deployment') o.spec.strategy ??= {};
  if (o.kind === 'Namespace') o.spec = {};
  if (o.kind === 'Service' || o.kind === 'Ingress') o.status = { loadBalancer: {} };
  else if (['Pod', 'Deployment', 'Job', 'CronJob', 'Namespace'].includes(o.kind)) o.status = {};
  return o;
}
export function show(o, format, short) {
  if (format === 'yaml') return toYaml(printed(o));
  if (format === 'json') return `${JSON.stringify(printed(o), null, 4)}\n`;
  if (format === 'name') return `${short}/${o.metadata.name}`;
  return null;
}
