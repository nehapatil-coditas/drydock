// An API server of plain objects and a reconcile loop that behaves like the Deployment, ReplicaSet and Service controllers.
import * as yaml from '../../vendor/js-yaml.mjs';
import { getopt } from './shell.js';
import { CmdError } from './vfs.js';
import { hash, table } from './util.js';
import { HUB, evalApp } from './apps.js';

const fail = (m, code = 1) => { const e = new CmdError(m, code); e.raw = true; throw e; };
const KINDS = {
  Pod: ['pods', 'pod', 'po'], Deployment: ['deployments', 'deployment', 'deploy'], ReplicaSet: ['replicasets', 'replicaset', 'rs'], Service: ['services', 'service', 'svc'],
  ConfigMap: ['configmaps', 'configmap', 'cm'], Secret: ['secrets', 'secret'], Namespace: ['namespaces', 'namespace', 'ns'], Node: ['nodes', 'node', 'no'], Ingress: ['ingresses', 'ingress', 'ing'],
  NetworkPolicy: ['networkpolicies', 'networkpolicy', 'netpol'], PersistentVolumeClaim: ['persistentvolumeclaims', 'persistentvolumeclaim', 'pvc'], Event: ['events', 'event', 'ev'], Endpoints: ['endpoints', 'ep'],
};
const API = { Deployment: 'apps/v1', ReplicaSet: 'apps/v1', Ingress: 'networking.k8s.io/v1', NetworkPolicy: 'networking.k8s.io/v1' };
const CLUSTERED = new Set(['Namespace', 'Node']);
const kindOf = (s) => Object.keys(KINDS).find((k) => KINDS[k].includes((s ?? '').toLowerCase().split('.')[0])) ?? fail(`error: the server doesn't have a resource type "${s}"`);
const plural = (k) => KINDS[k][0] + (API[k] ? '.' + API[k].split('/')[0] : '');
const short = (k) => k.toLowerCase() + (API[k] ? '.' + API[k].split('/')[0] : '');

export function newCluster(o = {}) {
  const nodes = o.nodes ?? [{ name: 'node-a', cpu: 2000, mem: 4096 }, { name: 'node-b', cpu: 2000, mem: 4096 }];
  return { ns: 'default', objs: {}, pods: [], events: [], forwards: [], n: 0, nodes: nodes.map((x) => ({ ready: true, labels: {}, ...x })), manifests: o.manifests ?? [], namespaces: ['default', 'kube-system', ...(o.namespaces ?? [])], ...(o.imagesExtra ? { imagesExtra: o.imagesExtra } : {}) };
}

const key = (kind, ns, name) => `${kind}/${CLUSTERED.has(kind) ? '' : ns}/${name}`;
const get = (k, kind, ns, name) => k.objs[key(kind, ns, name)];
const list = (k, kind, ns) => Object.values(k.objs).filter((o) => o.kind === kind && (!ns || o.metadata.namespace === ns));
const match = (sel, labels) => !!sel && Object.entries(sel).every(([a, b]) => labels?.[a] === String(b));
const memMi = (s) => (s == null ? null : parseFloat(s) * ({ Ki: 1 / 1024, Mi: 1, Gi: 1024, M: 0.954, G: 954 }[/[A-Za-z]+$/.exec(s)?.[0]] ?? 1 / 1048576));
const cpuM = (s) => (s == null ? null : String(s).endsWith('m') ? parseFloat(s) : parseFloat(s) * 1000);

function event(k, ns, type, reason, obj, msg) {
  const e = k.events.find((x) => x.obj === obj && x.reason === reason && x.msg === msg);
  if (e) { e.count++; return; }
  k.events.push({ ns, type, reason, obj, msg, count: 1 });
  if (k.events.length > 120) k.events.shift();
}

// ---- apply ------------------------------------------------------------------------------------

export function validate(o) {
  if (!o || typeof o !== 'object') return 'error: no objects passed to apply';
  if (!o.kind) return 'error: Object \'Kind\' is missing';
  if (!KINDS[o.kind]) return `error: no matches for kind "${o.kind}"`;
  if (!o.apiVersion) return 'error: Object \'apiVersion\' is missing';
  const want = API[o.kind] ?? 'v1';
  if (o.apiVersion !== want) return `error: no matches for kind "${o.kind}" in version "${o.apiVersion}" (expected ${want})`;
  if (!o.metadata?.name) return 'error: resource name may not be empty';
  if (!/^[a-z0-9]([-a-z0-9.]*[a-z0-9])?$/.test(o.metadata.name)) return `The ${o.kind} "${o.metadata.name}" is invalid: metadata.name: must be a lowercase RFC 1123 name`;
  const inv = (m) => `The ${o.kind} "${o.metadata.name}" is invalid: ${m}`;
  const pod = o.kind === 'Deployment' ? o.spec?.template?.spec : o.kind === 'Pod' ? o.spec : null;
  if (o.kind === 'Deployment') {
    if (!o.spec?.selector?.matchLabels) return inv('spec.selector: Required value');
    if (!match(o.spec.selector.matchLabels, o.spec.template?.metadata?.labels)) return inv('spec.template.metadata.labels: Invalid value: `selector` does not match template `labels`');
  }
  if (o.kind === 'Deployment' || o.kind === 'Pod') {
    if (!Array.isArray(pod?.containers) || !pod.containers.length) return inv('spec.containers: Required value');
    for (const c of pod.containers) {
      if (!c.name || !c.image) return inv('spec.containers[0]: name and image are required');
      for (const e of c.env ?? []) if (e.value != null && typeof e.value !== 'string') return inv(`env ${e.name}: value must be a string. Quote it.`);
      const r = c.resources;
      if (r?.requests?.memory && r?.limits?.memory && memMi(r.requests.memory) > memMi(r.limits.memory)) return inv('resources.requests: must be less than or equal to memory limit');
    }
  }
  if (o.kind === 'Service' && !o.spec?.ports?.length) return inv('spec.ports: Required value');
  return null;
}

function applyObj(w, o, ns) {
  const err = validate(o);
  if (err) fail(err);
  const k = w.k8s;
  o = structuredClone(o);
  o.metadata.namespace ??= ns;
  if (o.kind === 'Namespace') { delete o.metadata.namespace; if (!k.namespaces.includes(o.metadata.name)) k.namespaces.push(o.metadata.name); }
  else if (!k.namespaces.includes(o.metadata.namespace)) fail(`Error from server (NotFound): namespaces "${o.metadata.namespace}" not found`);
  if (o.kind === 'Secret' && o.stringData) { o.data = { ...o.data, ...Object.fromEntries(Object.entries(o.stringData).map(([a, b]) => [a, btoa(b)])) }; delete o.stringData; }
  if (o.kind === 'Pod') return applyPod(w, o);
  const id = key(o.kind, o.metadata.namespace, o.metadata.name);
  const old = k.objs[id];
  if (o.kind === 'Deployment') { o.spec.replicas ??= old?.spec.replicas ?? 1; o.status = old?.status ?? { rev: 0, sets: [] }; }
  const same = old && JSON.stringify({ ...old, status: 0 }) === JSON.stringify({ ...o, status: 0 });
  if (!same) k.objs[id] = o;
  return `${short(o.kind)}/${o.metadata.name} ${!old ? 'created' : same ? 'unchanged' : 'configured'}`;
}

function applyPod(w, o) {
  const k = w.k8s;
  if (k.pods.some((p) => p.ns === o.metadata.namespace && p.name === o.metadata.name)) return `pod/${o.metadata.name} unchanged`;
  k.pods.push(mkPod(w, { ns: o.metadata.namespace, name: o.metadata.name, labels: o.metadata.labels ?? {}, spec: o.spec }));
  return `pod/${o.metadata.name} created`;
}

const mkPod = (w, p) => ({ restarts: 0, born: w.tick, ip: `10.244.${1 + (w.k8s.n % 3)}.${10 + (w.k8s.n++ % 200)}`, status: 'Pending', ready: false, logs: [], node: null, ...p });

export function loadYaml(text) {
  try { return yaml.loadAll(text).filter(Boolean).flatMap((o) => (o.kind === 'List' ? o.items : [o])); } catch (e) { return fail(`error: error parsing manifest: ${e.reason ?? e.message}${e.mark ? ` at line ${e.mark.line + 1}` : ''}`); }
}

// ---- controllers ------------------------------------------------------------------------------

function envOf(w, ns, c) {
  const env = {};
  for (const f of c.envFrom ?? []) {
    const kind = f.configMapRef ? 'ConfigMap' : 'Secret';
    const name = (f.configMapRef ?? f.secretRef)?.name;
    const o = get(w.k8s, kind, ns, name);
    if (!o) return { err: `${kind.toLowerCase()} "${name}" not found` };
    for (const [a, b] of Object.entries(o.data ?? {})) env[a] = kind === 'Secret' ? decode(b) : String(b);
  }
  for (const e of c.env ?? []) {
    const r = e.valueFrom?.configMapKeyRef ?? e.valueFrom?.secretKeyRef;
    if (!r) { env[e.name] = e.value ?? ''; continue; }
    const kind = e.valueFrom.configMapKeyRef ? 'ConfigMap' : 'Secret';
    const o = get(w.k8s, kind, ns, r.name);
    if (!o) return { err: `${kind.toLowerCase()} "${r.name}" not found` };
    if (!(r.key in (o.data ?? {}))) return { err: `couldn't find key ${r.key} in ${kind} ${ns}/${r.name}` };
    env[e.name] = kind === 'Secret' ? decode(o.data[r.key]) : String(o.data[r.key]);
  }
  return { env };
}
const decode = (b) => { try { return atob(b); } catch { return b; } };

function imageInfo(w, image) {
  const ref = /:[^/]+$/.test(image) ? image : `${image}:latest`;
  const a = w.apps[ref];
  if (a) return { app: a };
  const reg = w.docker.registry[ref];
  if (reg) return { img: reg };
  if (HUB[ref]) return { hub: HUB[ref] };
  return null;
}

// Computes what a pod's containers would do right now, without side effects.
function outcome(w, p) {
  const { spec, ns } = p;
  const c = spec.containers[0];
  const bad = (status, reason, msg, x) => ({ status, ready: false, reason, msg, ...x });
  for (const v of spec.volumes ?? []) {
    const pvc = v.persistentVolumeClaim?.claimName;
    if (pvc && !get(w.k8s, 'PersistentVolumeClaim', ns, pvc)) return bad('Pending', 'FailedScheduling', `persistentvolumeclaim "${pvc}" not found`);
    const cm = v.configMap?.name;
    if (cm && !get(w.k8s, 'ConfigMap', ns, cm)) return bad('ContainerCreating', 'FailedMount', `MountVolume.SetUp failed for volume "${v.name}" : configmap "${cm}" not found`);
  }
  const info = imageInfo(w, c.image);
  if (!info) return bad('ImagePullBackOff', 'Failed', `Failed to pull image "${c.image}": manifest unknown: not found`);
  const { env, err } = envOf(w, ns, c);
  if (err) return bad('CreateContainerConfigError', 'Failed', `Error: ${err}`);
  const a = info.app ?? {};
  const limit = memMi(c.resources?.limits?.memory);
  if (a.mem && limit != null && limit < a.mem) return bad('CrashLoopBackOff', 'BackOff', 'Back-off restarting failed container', { exit: 137, term: 'OOMKilled', logs: [...(a.logs ?? ['starting']), 'loading catalog into memory'] });
  let port = a.port;
  let logs = a.logs ?? [];
  let body = a.body;
  const reach = (h, prt) => { const r = findService(w, h, ns); return !!r && r.eps.length > 0 && r.port(prt) != null; };
  if (info.app) {
    for (const n of a.needs ?? []) if (!env[n]) return bad('CrashLoopBackOff', 'BackOff', 'Back-off restarting failed container', { exit: 1, term: 'Error', logs: [`FATAL: environment variable ${n} is required`] });
    for (const n of a.urls ?? []) { const u = /:\/\/(?:[^@/]*@)?([\w.-]+)(?::(\d+))?/.exec(env[n] ?? ''); if (!u || !reach(u[1], Number(u[2] ?? 80))) return bad('CrashLoopBackOff', 'BackOff', 'Back-off restarting failed container', { exit: 1, term: 'Error', logs: [`connecting to ${n}=${env[n] ?? ''}`, `FATAL: dial tcp ${u?.[1] ?? '?'}:${u?.[2] ?? 80}: no route to host or name does not resolve`] }); }
    if (a.portEnv && env[a.portEnv]) port = Number(env[a.portEnv]);
  } else {
    const im = info.img;
    const r = evalApp({ app: im ? im.app : info.hub.app, files: im ? Object.fromEntries(Object.entries(im.files).map(([x, v]) => [x, v.c ?? v])) : {}, cmd: c.command || c.args ? [...(c.command ?? []), ...(c.args ?? [])] : im?.config.cmd, env, workdir: im?.config.workdir, reach });
    if (!r.ok) return r.code || !r.oneShot ? bad('CrashLoopBackOff', 'BackOff', 'Back-off restarting failed container', { exit: r.code, term: r.code ? 'Error' : 'Completed', logs: r.logs }) : bad(p.owner ? 'CrashLoopBackOff' : 'Completed', 'Completed', '', { exit: 0, term: 'Completed', logs: r.logs });
    ({ port, logs } = r);
    body = r.body ?? (r.app === 'nginx' ? '<h1>Welcome to nginx!</h1>\n' : 'ok\n');
  }
  const probe = (pr) => {
    if (!pr) return null;
    const h = pr.httpGet ?? pr.tcpSocket;
    if (!h) return null;
    const prt = typeof h.port === 'string' ? c.ports?.find((x) => x.name === h.port)?.containerPort : h.port;
    if (prt !== port) return `dial tcp ${p.ip}:${prt}: connect: connection refused`;
    if (pr.httpGet && a.paths && !a.paths.includes(h.path ?? '/')) return 'HTTP probe failed with statuscode: 404';
    if (a.boot && (pr.initialDelaySeconds ?? 0) + (pr.periodSeconds ?? 10) * (pr.failureThreshold ?? 3) < a.boot && pr === c.livenessProbe && !c.startupProbe) return `Get "http://${p.ip}:${prt}${h.path ?? '/'}": context deadline exceeded`;
    return null;
  };
  const live = probe(c.livenessProbe);
  if (live) return bad('CrashLoopBackOff', 'Unhealthy', `Liveness probe failed: ${live}`, { exit: 137, term: 'Error', logs, probe: true });
  const rd = probe(c.readinessProbe);
  if (rd) return { status: 'Running', ready: false, reason: 'Unhealthy', msg: `Readiness probe failed: ${rd}`, logs, port, body };
  return { status: 'Running', ready: true, logs, port, body, env };
}

function schedule(w, p) {
  const k = w.k8s;
  const req = p.spec.containers.reduce((a, c) => ({ cpu: a.cpu + (cpuM(c.resources?.requests?.cpu ?? c.resources?.limits?.cpu) ?? 0), mem: a.mem + (memMi(c.resources?.requests?.memory ?? c.resources?.limits?.memory) ?? 0) }), { cpu: 0, mem: 0 });
  p.req = req;
  const why = {};
  const no = (r) => { why[r] = (why[r] ?? 0) + 1; return false; };
  const fits = k.nodes.filter((n) => {
    if (!n.ready) return no('node(s) had untolerated taint {node.kubernetes.io/not-ready: }');
    if (n.cordoned) return no('node(s) were unschedulable');
    if (p.spec.nodeSelector && !match(p.spec.nodeSelector, { 'kubernetes.io/hostname': n.name, ...n.labels })) return no("node(s) didn't match Pod's node affinity/selector");
    if (n.taint && !(p.spec.tolerations ?? []).some((t) => t.key === n.taint.key)) return no(`node(s) had untolerated taint {${n.taint.key}: ${n.taint.value}}`);
    const u = usage(k, n.name);
    if (u.cpu + req.cpu > n.cpu) return no('Insufficient cpu');
    if (u.mem + req.mem > n.mem) return no('Insufficient memory');
    return true;
  }).sort((a, b) => usage(k, a.name).pods - usage(k, b.name).pods);
  if (!fits.length) return `0/${k.nodes.length} nodes are available: ${Object.entries(why).map(([r, n]) => `${n} ${r}`).join(', ')}.`;
  p.node = fits[0].name;
  event(k, p.ns, 'Normal', 'Scheduled', `pod/${p.name}`, `Successfully assigned ${p.ns}/${p.name} to ${p.node}`);
  return null;
}

const usage = (k, node) => k.pods.filter((p) => p.node === node).reduce((a, p) => ({ cpu: a.cpu + (p.req?.cpu ?? 0), mem: a.mem + (p.req?.mem ?? 0), pods: a.pods + 1 }), { cpu: 0, mem: 0, pods: 0 });

function settle(w, p) {
  const k = w.k8s;
  if (p.node && !k.nodes.find((n) => n.name === p.node)?.ready) p.node = null;
  if (!p.node) {
    const err = schedule(w, p);
    if (err) { Object.assign(p, { status: 'Pending', ready: false, reason: 'FailedScheduling', msg: err }); event(k, p.ns, 'Warning', 'FailedScheduling', `pod/${p.name}`, err); return; }
  }
  const o = outcome(w, p);
  if (o.status === 'CrashLoopBackOff' && p.tick !== w.tick) p.restarts += p.restarts ? 1 : 2;
  p.tick = w.tick;
  Object.assign(p, { reason: null, msg: null, exit: null, term: null, port: null, body: null, probe: false }, o);
  if (o.msg) event(k, p.ns, 'Warning', o.reason, `pod/${p.name}`, o.msg);
  else if (o.ready) event(k, p.ns, 'Normal', 'Started', `pod/${p.name}`, `Started container ${p.spec.containers[0].name}`);
}

export function reconcile(w) {
  const k = w.k8s;
  if (k.manifests?.length) { const m = k.manifests; k.manifests = []; for (const t of m) for (const o of loadYaml(t)) applyObj(w, o, 'default'); }
  k.pods = k.pods.filter((p) => k.namespaces.includes(p.ns) && !(k.nodes.find((n) => n.name === p.node && !n.ready) && p.owner));
  // Pods may depend on each other through Services, so run until nothing changes.
  for (let pass = 0; pass < 6; pass++) {
    const before = snapshot(k);
    for (const d of list(k, 'Deployment')) reconcileDeployment(w, d);
    for (const p of k.pods) settle(w, p);
    if (snapshot(k) === before) break;
  }
}
const snapshot = (k) => k.pods.map((p) => p.name + p.status + p.ready + p.node).join();

function reconcileDeployment(w, d) {
  const k = w.k8s;
  const { name, namespace: ns } = d.metadata;
  const h = hash(JSON.stringify(d.spec.template)).slice(0, 9);
  const st = d.status;
  let cur = st.sets.find((s) => s.h === h);
  if (!cur) st.sets.push(cur = { h, template: structuredClone(d.spec.template), rev: 0 });
  if (cur.rev !== st.rev || !st.rev) { cur.rev = ++st.rev; cur.cause = d.metadata.annotations?.['kubernetes.io/change-cause']; }
  if (d.spec.paused) return;
  const pods = (s) => k.pods.filter((p) => p.owner === `${name}-${s.h}` && p.ns === ns);
  const want = Number(d.spec.replicas);
  const scale = (s, n) => {
    const ps = pods(s).sort((a, b) => Number(b.ready) - Number(a.ready));
    const drop = new Set(ps.slice(n));
    if (drop.size) k.pods = k.pods.filter((p) => !drop.has(p));
    for (let i = ps.length; i < n; i++) k.pods.push(mkPod(w, { ns, owner: `${name}-${s.h}`, deploy: name, name: `${name}-${s.h}-${hash(name + s.h + k.n).slice(0, 5)}`, labels: { ...s.template.metadata.labels, 'pod-template-hash': s.h }, spec: s.template.spec }));
  };
  const old = st.sets.filter((s) => s !== cur);
  if (d.spec.strategy?.type === 'Recreate') { old.forEach((s) => scale(s, 0)); scale(cur, want); return; }
  const oldPods = old.flatMap(pods);
  if (!oldPods.length) { scale(cur, want); return; }
  const pct = (v, def, up) => { v ??= def; return typeof v === 'string' ? Math[up ? 'ceil' : 'floor']((parseFloat(v) / 100) * want) : v; };
  const surge = pct(d.spec.strategy?.rollingUpdate?.maxSurge, '25%', true);
  const unavail = pct(d.spec.strategy?.rollingUpdate?.maxUnavailable, '25%', false);
  const probe = pods(cur)[0] ?? (scale(cur, 1), pods(cur)[0]);
  settle(w, probe);
  if (probe?.ready) { old.forEach((s) => scale(s, 0)); scale(cur, want); return; }
  // The new version never becomes ready, so the rollout stalls and most old pods keep serving.
  let keep = Math.max(0, want - unavail);
  for (const s of old.sort((a, b) => b.rev - a.rev)) { const n = Math.min(keep, pods(s).length); scale(s, n); keep -= n; }
  scale(cur, Math.min(want, surge + unavail || 1));
}

// ---- network ----------------------------------------------------------------------------------

export function endpoints(w, s) { return s.spec.selector ? w.k8s.pods.filter((p) => p.ns === s.metadata.namespace && p.ready && match(s.spec.selector, p.labels)) : []; }

function findService(w, host, ns) {
  const [name, n2] = host.split('.');
  const s = get(w.k8s, 'Service', n2 ?? ns, name);
  if (!s) return null;
  const eps = endpoints(w, s);
  return { s, eps, port: (p) => { const sp = s.spec.ports.find((x) => x.port === p); return sp ? target(sp, eps[0]) : null; } };
}
const target = (sp, pod) => { const t = sp.targetPort ?? sp.port; return typeof t === 'string' ? pod?.spec.containers[0].ports?.find((x) => x.name === t)?.containerPort ?? null : t; };

function allowed(w, from, to) {
  const pol = list(w.k8s, 'NetworkPolicy', to.ns).filter((n) => match(n.spec.podSelector?.matchLabels ?? {}, to.labels) && (n.spec.policyTypes ?? ['Ingress']).includes('Ingress'));
  if (!pol.length) return true;
  return pol.some((n) => (n.spec.ingress ?? []).some((r) => !r.from || r.from.some((f) => f.podSelector && from && from.ns === to.ns && match(f.podSelector.matchLabels ?? {}, from.labels))));
}

function hitService(w, r, port, from, host) {
  const refused = { err: `Failed to connect to ${host} port ${port}: Connection refused`, exit: 7 };
  if (!r.s.spec.ports.some((x) => x.port === port)) return { err: `Failed to connect to ${host} port ${port}: Connection timed out`, exit: 28 };
  if (!r.eps.length) return refused;
  const pod = r.eps[w.tick % r.eps.length];
  if (!allowed(w, from, pod)) return { err: `Failed to connect to ${host} port ${port}: Connection timed out`, exit: 28 };
  if (r.port(port) !== pod.port) return refused;
  return { code: 200, body: pod.body ?? 'ok\n' };
}

// What n requests to a Service would meet, from an unlabelled Pod in its namespace. Changes nothing.
export function tryService(w, s, n = 8) {
  const { name, namespace: ns } = s.metadata;
  const eps = endpoints(w, s);
  const tick = w.tick;
  try {
    return Array.from({ length: n }, (_, i) => {
      w.tick = i;
      const r = hitService(w, findService(w, name, ns), s.spec.ports[0].port, { ns, labels: {} }, name);
      return { pod: eps.length ? eps[i % eps.length].name : null, ok: r.code === 200, why: eps.length ? r.err : 'no Pod is ready behind this Service' };
    });
  } finally { w.tick = tick; }
}

export function k8sHttp(w, req, origin) {
  if (!w.k8s) return null;
  if (origin.kind === 'pod') {
    const self = w.k8s.pods.find((p) => p.name === origin.name && p.ns === origin.ns) ?? { ns: origin.ns, labels: origin.labels ?? {} };
    if (req.host === 'localhost' || req.host === '127.0.0.1') return self.port === req.port ? { code: 200, body: self.body ?? 'ok\n' } : { err: `Failed to connect to ${req.host} port ${req.port}: Connection refused`, exit: 7 };
    const direct = w.k8s.pods.find((p) => p.ip === req.host);
    if (direct) return !allowed(w, self, direct) ? { err: `Failed to connect to ${req.host} port ${req.port}: Connection timed out`, exit: 28 } : direct.port === req.port ? { code: 200, body: direct.body ?? 'ok\n' } : { err: `Failed to connect to ${req.host} port ${req.port}: Connection refused`, exit: 7 };
    const r = findService(w, req.host, self.ns);
    return r ? hitService(w, r, req.port, self, req.host) : { err: `Could not resolve host: ${req.host}`, exit: 6 };
  }
  if (origin.kind) return null;
  const local = req.host === 'localhost' || req.host === '127.0.0.1';
  const fw = local && w.k8s.forwards.find((f) => f.local === req.port);
  if (fw) {
    if (fw.kind === 'Service') { const r = findService(w, fw.name, fw.ns); return r?.eps.length ? (r.port(fw.remote) === r.eps[0].port ? { code: 200, body: r.eps[0].body ?? 'ok\n' } : { err: 'Empty reply from server', exit: 52 }) : { err: 'Empty reply from server', exit: 52 }; }
    const p = w.k8s.pods.find((x) => x.name === fw.name);
    return p?.port === fw.remote ? { code: 200, body: p.body ?? 'ok\n' } : { err: 'Empty reply from server', exit: 52 };
  }
  const node = w.k8s.nodes.some((n) => n.name === req.host) || local;
  const np = node && list(w.k8s, 'Service').find((s) => s.spec.type === 'NodePort' && s.spec.ports.some((p) => p.nodePort === req.port));
  if (np) return hitService(w, findService(w, np.metadata.name, np.metadata.namespace), np.spec.ports.find((p) => p.nodePort === req.port).port, null, req.host);
  const host = req.from.headers?.host ?? req.host;
  for (const ing of list(w.k8s, 'Ingress')) for (const r of ing.spec.rules ?? []) if (r.host === host && [80, 443].includes(req.port)) {
    const path = (r.http?.paths ?? []).filter((p) => (p.pathType === 'Exact' ? req.path === p.path : req.path.startsWith(p.path))).sort((a, b) => b.path.length - a.path.length)[0];
    if (!path) return { code: 404, body: 'default backend - 404\n' };
    const b = path.backend.service;
    const sv = findService(w, b.name, ing.metadata.namespace);
    const res = sv ? hitService(w, sv, b.port.number, { ns: 'ingress', labels: {} }, b.name) : null;
    return !res || res.err ? { code: 503, body: '<h1>503 Service Temporarily Unavailable</h1>\n' } : res;
  }
  return null;
}

// ---- kubectl ----------------------------------------------------------------------------------

const readyOf = (k, d) => { const ps = k.pods.filter((p) => p.deploy === d.metadata.name && p.ns === d.metadata.namespace); const h = hash(JSON.stringify(d.spec.template)).slice(0, 9); return { ps, ready: ps.filter((p) => p.ready).length, updated: ps.filter((p) => p.owner.endsWith(h)).length }; };
const podObj = (p) => ({ apiVersion: 'v1', kind: 'Pod', metadata: { name: p.name, namespace: p.ns, labels: p.labels }, spec: { ...p.spec, nodeName: p.node }, status: { phase: p.status === 'Pending' || /Image|Config|Creating/.test(p.status) ? 'Pending' : 'Running', podIP: p.ip, containerStatuses: [{ name: p.spec.containers[0].name, ready: p.ready, restartCount: p.restarts, ...(p.term ? { lastState: { terminated: { exitCode: p.exit, reason: p.term } } } : {}) }] } });
const clean = (o) => { const c = structuredClone(o); if (c.kind === 'Deployment') c.status = { replicas: c.spec.replicas }; return c; };

function rows(w, kind, items, wide) {
  const k = w.k8s;
  const age = (t) => `${Math.max(1, Math.round((w.tick - (t ?? 0)) / 3))}m`;
  const port = (s) => s.spec.ports.map((p) => `${p.port}${p.nodePort ? ':' + p.nodePort : ''}/TCP`).join(',');
  const T = {
    Pod: [['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(wide ? ['IP', 'NODE'] : [])], (p) => [p.name, `${p.ready ? 1 : 0}/${p.spec.containers.length}`, p.term === 'OOMKilled' && p.restarts % 2 ? 'OOMKilled' : p.status, p.restarts, age(p.born), ...(wide ? [p.ip, p.node ?? '<none>'] : [])]],
    Deployment: [['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', ...(wide ? ['IMAGES'] : [])], (d) => { const r = readyOf(k, d); return [d.metadata.name, `${r.ready}/${d.spec.replicas}`, r.updated, r.ready, ...(wide ? [d.spec.template.spec.containers.map((c) => c.image).join(',')] : [])]; }],
    ReplicaSet: [['NAME', 'DESIRED', 'CURRENT', 'READY'], (r) => [r.metadata.name, r.n, r.n, r.ready]],
    Service: [['NAME', 'TYPE', 'CLUSTER-IP', 'PORT(S)', ...(wide ? ['SELECTOR'] : [])], (s) => [s.metadata.name, s.spec.type ?? 'ClusterIP', `10.96.${s.metadata.name.length}.${10 + s.metadata.name.charCodeAt(0)}`, port(s), ...(wide ? [Object.entries(s.spec.selector ?? {}).map((x) => x.join('=')).join(',') || '<none>'] : [])]],
    Endpoints: [['NAME', 'ENDPOINTS'], (s) => [s.metadata.name, endpoints(w, s).map((p) => `${p.ip}:${target(s.spec.ports[0], p)}`).join(',') || '<none>']],
    ConfigMap: [['NAME', 'DATA'], (c) => [c.metadata.name, Object.keys(c.data ?? {}).length]],
    Secret: [['NAME', 'TYPE', 'DATA'], (c) => [c.metadata.name, c.type ?? 'Opaque', Object.keys(c.data ?? {}).length]],
    Namespace: [['NAME', 'STATUS'], (n) => [n.metadata.name, 'Active']],
    Node: [['NAME', 'STATUS', 'VERSION'], (n) => [n.metadata.name, (n.ready ? 'Ready' : 'NotReady') + (n.cordoned ? ',SchedulingDisabled' : ''), 'v1.31.2']],
    Ingress: [['NAME', 'HOSTS', 'PORTS'], (i) => [i.metadata.name, (i.spec.rules ?? []).map((r) => r.host).join(','), 80]],
    NetworkPolicy: [['NAME', 'POD-SELECTOR'], (n) => [n.metadata.name, Object.entries(n.spec.podSelector?.matchLabels ?? {}).map((x) => x.join('=')).join(',') || '<none>']],
    PersistentVolumeClaim: [['NAME', 'STATUS', 'CAPACITY'], (p) => [p.metadata.name, 'Bound', p.spec?.resources?.requests?.storage ?? '']],
    Event: [['TYPE', 'REASON', 'OBJECT', 'MESSAGE'], (e) => [e.type, e.reason, e.obj, e.msg + (e.count > 1 ? ` (x${e.count})` : '')]],
  }[kind];
  return [T[0], ...items.map(T[1])];
}

function items(w, kind, ns, name, sel) {
  if (name === '') fail('error: arguments in resource/name form must have a single resource and name');
  const k = w.k8s;
  let r;
  if (kind === 'Pod') r = k.pods.filter((p) => !ns || p.ns === ns);
  else if (kind === 'Node') r = k.nodes.map((n) => ({ kind, metadata: { name: n.name, labels: { 'kubernetes.io/hostname': n.name, ...n.labels } }, ...n }));
  else if (kind === 'Namespace') r = k.namespaces.map((n) => ({ apiVersion: 'v1', kind, metadata: { name: n } }));
  else if (kind === 'Event') r = k.events.filter((e) => !ns || e.ns === ns);
  else if (kind === 'Endpoints') r = list(k, 'Service', ns);
  else if (kind === 'ReplicaSet') r = list(k, 'Deployment', ns).flatMap((d) => d.status.sets.map((s) => { const ps = k.pods.filter((p) => p.owner === `${d.metadata.name}-${s.h}`); return { kind, metadata: { name: `${d.metadata.name}-${s.h}`, namespace: d.metadata.namespace, labels: s.template.metadata.labels }, n: ps.length, ready: ps.filter((p) => p.ready).length }; }));
  else r = list(k, kind, ns);
  const nm = (o) => o.metadata?.name ?? o.name;
  if (name) r = r.filter((o) => nm(o) === name);
  if (sel) { const s = Object.fromEntries(sel.split(',').map((x) => x.split(/==?/))); r = r.filter((o) => match(s, o.metadata?.labels ?? o.labels)); }
  if (name && !r.length) fail(`Error from server (NotFound): ${plural(kind)} "${name}" not found`);
  return r;
}

function describe(w, kind, o) {
  const k = w.k8s;
  const ev = (obj) => { const e = k.events.filter((x) => x.obj === obj).slice(-8); return e.length ? 'Events:\n' + table([['  Type', 'Reason', 'Message'], ...e.map((x) => ['  ' + x.type, x.reason, x.msg + (x.count > 1 ? ` (x${x.count})` : '')])]) : 'Events:  <none>\n'; };
  const labels = (l) => Object.entries(l ?? {}).map((x) => x.join('=')).join(',') || '<none>';
  if (kind === 'Pod') {
    const c = o.spec.containers[0];
    const pr = (n, p) => (p ? `    ${n}:  ${p.httpGet ? `http-get :${p.httpGet.port}${p.httpGet.path ?? '/'}` : `tcp :${p.tcpSocket?.port}`} delay=${p.initialDelaySeconds ?? 0}s period=${p.periodSeconds ?? 10}s #failure=${p.failureThreshold ?? 3}\n` : '');
    return `Name:         ${o.name}\nNamespace:    ${o.ns}\nNode:         ${o.node ?? '<none>'}\nLabels:       ${labels(o.labels)}\nStatus:       ${o.status}\nIP:           ${o.ip}\nControlled By: ${o.owner ? 'ReplicaSet/' + o.owner : '<none>'}\nContainers:\n  ${c.name}:\n    Image:         ${c.image}\n    Ready:         ${o.ready}\n    Restart Count: ${o.restarts}\n${o.term ? `    State:         Waiting\n      Reason:      ${o.status}\n    Last State:    Terminated\n      Reason:      ${o.term}\n      Exit Code:   ${o.exit}\n` : `    State:         ${o.status === 'Running' ? 'Running' : `Waiting\n      Reason:      ${o.status}`}\n`}${c.resources ? `    Limits:        ${labels(c.resources.limits)}\n    Requests:      ${labels(c.resources.requests)}\n` : ''}${pr('Liveness', c.livenessProbe)}${pr('Readiness', c.readinessProbe)}    Environment:   ${(c.env ?? []).map((e) => `${e.name}: ${e.value ?? `<set from ${JSON.stringify(e.valueFrom)}>`}`).join('\n                   ') || '<none>'}\n${o.spec.nodeSelector ? `Node-Selectors: ${labels(o.spec.nodeSelector)}\n` : ''}${ev('pod/' + o.name)}`;
  }
  if (kind === 'Deployment') { const r = readyOf(k, o); return `Name:       ${o.metadata.name}\nNamespace:  ${o.metadata.namespace}\nSelector:   ${labels(o.spec.selector.matchLabels)}\nReplicas:   ${o.spec.replicas} desired | ${r.updated} updated | ${r.ps.length} total | ${r.ready} available | ${r.ps.length - r.ready} unavailable\nStrategy:   ${o.spec.strategy?.type ?? 'RollingUpdate'}\nPod Template:\n  Labels:  ${labels(o.spec.template.metadata.labels)}\n${o.spec.template.spec.containers.map((c) => `  ${c.name}: ${c.image}`).join('\n')}\nRevision:   ${o.status.rev}\n`; }
  if (kind === 'Service') return `Name:        ${o.metadata.name}\nNamespace:   ${o.metadata.namespace}\nSelector:    ${labels(o.spec.selector)}\nType:        ${o.spec.type ?? 'ClusterIP'}\nPort:        ${o.spec.ports.map((p) => `${p.port}/TCP`).join(', ')}\nTargetPort:  ${o.spec.ports.map((p) => p.targetPort ?? p.port).join(', ')}\nEndpoints:   ${rows(w, 'Endpoints', [o])[1][1]}\n`;
  if (kind === 'Node') { const u = usage(k, o.name); return `Name:          ${o.name}\nLabels:        ${labels(o.metadata.labels)}\nTaints:        ${o.taint ? `${o.taint.key}=${o.taint.value}:NoSchedule` : o.cordoned ? 'node.kubernetes.io/unschedulable:NoSchedule' : '<none>'}\nUnschedulable: ${!!o.cordoned}\nReady:         ${o.ready}\nCapacity:      cpu ${o.cpu}m, memory ${o.mem}Mi\nAllocated:     cpu ${u.cpu}m, memory ${Math.round(u.mem)}Mi, pods ${u.pods}\n`; }
  if (kind === 'Secret') return `Name:  ${o.metadata.name}\nType:  ${o.type ?? 'Opaque'}\n\nData\n====\n${Object.entries(o.data ?? {}).map(([a, b]) => `${a}:  ${decode(b).length} bytes`).join('\n')}\n`;
  return yaml.dump(clean(o));
}

const EXAMPLES = {
  describe: 'kubectl describe pod NAME',
  exec: 'kubectl exec -it POD -- sh', run: 'kubectl run NAME --image=IMAGE', logs: 'kubectl logs POD', top: 'kubectl top pods', 'port-forward': 'kubectl port-forward svc/NAME 8080:80',
  cordon: 'kubectl cordon NODE', uncordon: 'kubectl uncordon NODE', drain: 'kubectl drain NODE', set: 'kubectl set image deploy/NAME CONTAINER=IMAGE', expose: 'kubectl expose deploy NAME --port=80',
  edit: 'kubectl edit deploy NAME', patch: "kubectl patch deploy NAME -p '{...}'", label: 'kubectl label pod NAME key=value', taint: 'kubectl taint nodes NODE key=value:NoSchedule', create: 'kubectl create -f FILE', delete: 'kubectl delete pod NAME',
};
const splitRef = (args) => (args[0]?.includes('/') ? args.flatMap((a) => a.split('/')).slice(0, 2).concat(args.slice(1)) : args);

function podFor(w, ns, ref) {
  let [kind, name] = ref.includes('/') ? ref.split('/') : ['pod', ref];
  kind = kindOf(kind);
  if (kind === 'Pod') return items(w, 'Pod', ns, name)[0];
  const o = items(w, kind, ns, name)[0];
  const sel = kind === 'Deployment' ? o.spec.selector.matchLabels : o.spec.selector;
  return w.k8s.pods.filter((p) => p.ns === ns && match(sel, p.labels)).sort((a, b) => Number(b.ready) - Number(a.ready))[0] ?? fail(`error: no pods found for ${ref}`);
}

function editDeploy(w, ns, ref, fn) {
  const [, name] = ref.includes('/') ? ref.split('/') : [0, ref];
  const d = items(w, 'Deployment', ns, name)[0];
  fn(d.spec.template.spec.containers, d);
  return name;
}

function template(name, image, port, replicas = 1) {
  return { apiVersion: 'apps/v1', kind: 'Deployment', metadata: { name, labels: { app: name } }, spec: { replicas, selector: { matchLabels: { app: name } }, template: { metadata: { labels: { app: name } }, spec: { containers: [{ name: image.split('/').pop().split(':')[0], image, ...(port ? { ports: [{ containerPort: port }] } : {}) }] } } } };
}

const V = 'n namespace o output l selector f filename c container replicas image port target-port type name tail to-revision from-literal from-file limits requests p patch cause timeout local';
export const k8s = {
  k: (c) => k8s.kubectl(c),
  kubectl({ w, args, stdin }) {
    const k = w.k8s ?? fail('The connection to the server localhost:8080 was refused. This lab has no Kubernetes cluster.');
    const dd = args.indexOf('--');
    const tail = dd >= 0 ? args.slice(dd + 1) : [];
    const { f, all, _ } = getopt(dd >= 0 ? args.slice(0, dd) : args, V);
    const ns = f.n ?? f.namespace ?? k.ns;
    const [verb, ...r] = _;
    const out = f.o ?? f.output;
    if (!k.namespaces.includes(ns)) { if (verb === 'get') return { err: `No resources found in ${ns} namespace.` }; fail(`Error from server (NotFound): namespaces "${ns}" not found`); }
    const files = () => (all.f ?? all.filename ?? fail('error: must specify one of -f')).flatMap((x) => {
      if (x === '-') return loadYaml(stdin ?? '');
      const p = w.path(x);
      if (w.fs.isDir(p)) return w.fs.list(p).filter((n) => /\.ya?ml$/.test(n)).flatMap((n) => loadYaml(w.fs.read(`${p}/${n}`)));
      if (!w.fs.exists(p)) fail(`error: the path "${x}" does not exist`);
      return loadYaml(w.fs.read(p));
    });
    const create = (o) => {
      if (f['dry-run']) return out === 'yaml' ? yaml.dump(o) : `${short(o.kind)}/${o.metadata.name} created (dry run)`;
      if (o.kind !== 'Namespace' && get(k, o.kind, ns, o.metadata.name)) fail(`Error from server (AlreadyExists): ${plural(o.kind)} "${o.metadata.name}" already exists`);
      return applyObj(w, o, ns);
    };
    const least = { describe: 1, exec: 1, run: 1, logs: 1, top: 1, 'port-forward': 1, cordon: 1, uncordon: 1, drain: 1, set: 2, expose: 2, edit: 2, patch: 2, label: 2, taint: 3, ...(all.f || all.filename ? {} : { create: 1, delete: 1 }) }[verb] ?? 0;
    if ((verb === 'exec' || verb === 'port-forward' ? r : splitRef(r)).length < least && !(verb === 'logs' && (f.l || f.selector))) fail(`error: kubectl ${verb} is missing an argument. Example: ${EXAMPLES[verb]}`);
    switch (verb) {
      case undefined: case 'help': return 'Modelled here: get describe logs apply create delete scale rollout set expose exec run edit patch label cordon uncordon drain top port-forward autoscale config explain';
      case 'version': return 'Client Version: v1.31.2 (simulated)\nServer Version: v1.31.2';
      case 'cluster-info': return 'Kubernetes control plane is running at https://drydock-cluster:6443';
      case 'config': if (r[0] === 'set-context') { k.ns = ns; return 'Context "drydock" modified.'; } return r[0] === 'current-context' ? 'drydock' : yaml.dump({ 'current-context': 'drydock', namespace: k.ns });
      case 'explain': return EXPLAIN[(r[0] ?? '').toLowerCase()] ?? `Try one of: ${Object.keys(EXPLAIN).join(', ')}`;
      case 'get': {
        const ref = splitRef(r);
        if (!ref.length) fail('You must specify the type of resource to get, for example: kubectl get pods');
        const scope = f.A || f['all-namespaces'] ? null : ns;
        const kinds = ref[0] === 'all' ? ['Pod', 'Service', 'Deployment', 'ReplicaSet'] : ref[0].split(',').map(kindOf);
        const parts = [];
        for (const kind of kinds) {
          const names = ref.slice(1);
          const found = names.length ? names.flatMap((n) => items(w, kind, scope, n)) : items(w, kind, scope, null, f.l ?? f.selector);
          if (out && out !== 'wide') {
            const objs = found.map((o) => (kind === 'Pod' ? podObj(o) : clean(o)));
            if (out === 'name') { parts.push(objs.map((o) => `${short(kind)}/${o.metadata.name}`).join('\n')); continue; }
            const root = names.length === 1 ? objs[0] : { apiVersion: 'v1', kind: 'List', items: objs };
            if (out === 'yaml') parts.push(yaml.dump(root, { noRefs: true }));
            else if (out === 'json') parts.push(JSON.stringify(root, null, 2));
            else if (out.startsWith('jsonpath')) parts.push(jsonpath(out.slice(9).replace(/^['"]|['"]$/g, ''), root));
            else fail(`error: unable to match a printer suitable for the output format "${out}"`);
            continue;
          }
          if (!found.length) { if (kinds.length === 1) return { err: scope ? `No resources found in ${scope} namespace.` : 'No resources found' }; continue; }
          const t = rows(w, kind, found, out === 'wide');
          if (!scope) t.forEach((x, i) => x.unshift(i ? found[i - 1].metadata?.namespace ?? found[i - 1].ns ?? '' : 'NAMESPACE'));
          if (f['show-labels']) t.forEach((x, i) => x.push(i ? Object.entries(found[i - 1].metadata?.labels ?? found[i - 1].labels ?? {}).map((y) => y.join('=')).join(',') || '<none>' : 'LABELS'));
          if (kinds.length > 1) t.forEach((x, i) => { if (i) x[scope ? 0 : 1] = `${short(kind)}/${x[scope ? 0 : 1]}`; });
          parts.push(table(f['no-headers'] ? t.slice(1) : t));
        }
        return parts.join(kinds.length > 1 ? '\n' : '');
      }
      case 'describe': { const [kd, ...names] = splitRef(r); const kind = kindOf(kd); return items(w, kind, ns, null, f.l ?? f.selector).filter((o) => !names.length || names.some((n) => (o.metadata?.name ?? o.name).startsWith(n))).map((o) => describe(w, kind, o)).join('\n\n') || fail(`Error from server (NotFound): ${plural(kind)} "${names[0] ?? ''}" not found`); }
      case 'logs': {
        const sel = f.l ?? f.selector;
        const ps = sel ? items(w, 'Pod', ns, null, sel) : [podFor(w, ns, r[0] ?? fail('error: expected a pod name, for example: kubectl logs deploy/web'))];
        const lines = ps.flatMap((p) => {
          if (p.status === 'Pending' || /Image|Config|Creating/.test(p.status)) fail(`Error from server (BadRequest): container "${p.spec.containers[0].name}" in pod "${p.name}" is waiting to start: ${p.status}`);
          if ((f.previous || (f.p && f.p !== undefined)) && !p.restarts) fail(`Error from server (BadRequest): previous terminated container in pod "${p.name}" not found`);
          return p.logs ?? [];
        });
        return lines.slice(-(Number(f.tail) || 500)).join('\n');
      }
      case 'apply': return files().map((o) => applyObj(w, o, ns)).join('\n') || fail('error: no objects passed to apply');
      case 'diff': return files().map((o) => { const c = get(k, o.kind, o.metadata.namespace ?? ns, o.metadata.name); return c ? '' : `+ ${short(o.kind)}/${o.metadata.name}`; }).filter(Boolean).join('\n');
      case 'create': {
        if (f.f || f.filename) return files().map((o) => applyObj(w, o, ns)).join('\n');
        let [kd, name] = r;
        const kind = kindOf(kd);
        if (kind === 'Secret' && ['generic', 'tls', 'docker-registry'].includes(name)) name = r[2];
        if (!name) fail(`error: exactly one NAME is required, got 0`);
        if (kind === 'Deployment') return create(template(name, f.image ?? fail('error: required flag(s) "image" not set'), Number(f.port) || 0, Number(f.replicas ?? 1)));
        if (kind === 'Namespace') return create({ apiVersion: 'v1', kind, metadata: { name } });
        if (kind === 'ConfigMap' || kind === 'Secret') {
          const data = {};
          for (const l of all['from-literal'] ?? []) data[l.slice(0, l.indexOf('='))] = l.slice(l.indexOf('=') + 1);
          for (const l of all['from-file'] ?? []) { const [a, b] = l.includes('=') ? l.split('=') : [l.split('/').pop(), l]; data[a] = w.fs.read(w.path(b)); }
          return create({ apiVersion: 'v1', kind, metadata: { name }, data: kind === 'Secret' ? Object.fromEntries(Object.entries(data).map(([a, b]) => [a, btoa(b)])) : data });
        }
        return fail(`kubectl create ${kd}: write a manifest and use kubectl apply -f instead`);
      }
      case 'delete': {
        const refs = f.f || f.filename ? files().map((o) => [o.kind, o.metadata.name]) : (() => { const [kd, ...n] = splitRef(r); const kind = kindOf(kd); return (n.length ? n : f.all || f.l || f.selector ? items(w, kind, ns, null, f.l ?? f.selector).map((o) => o.metadata?.name ?? o.name) : fail('error: resource(s) were provided, but no name was specified')).map((x) => [kind, x]); })();
        return refs.map(([kind, name]) => {
          items(w, kind, ns, name);
          if (kind === 'Pod') k.pods = k.pods.filter((p) => !(p.ns === ns && p.name === name));
          else if (kind === 'Namespace') { k.namespaces = k.namespaces.filter((n) => n !== name); for (const id of Object.keys(k.objs)) if (k.objs[id].metadata.namespace === name) delete k.objs[id]; }
          else { delete k.objs[key(kind, ns, name)]; if (kind === 'Deployment') k.pods = k.pods.filter((p) => !(p.deploy === name && p.ns === ns)); }
          return `${short(kind)} "${name}" deleted`;
        }).join('\n');
      }
      case 'scale': { const [, name] = splitRef(r); const d = items(w, 'Deployment', ns, name ?? r[0])[0]; if (f.replicas == null) fail('error: --replicas is required'); d.spec.replicas = Number(f.replicas); return `deployment.apps/${d.metadata.name} scaled`; }
      case 'rollout': {
        const [act, ...x] = r;
        const [, name] = splitRef(x);
        const d = items(w, 'Deployment', ns, name ?? fail('error: name a deployment, for example deploy/web'))[0];
        const s = readyOf(k, d);
        if (act === 'status') return s.updated >= d.spec.replicas && s.ready >= d.spec.replicas ? `deployment "${name}" successfully rolled out` : { err: `Waiting for deployment "${name}" rollout to finish: ${s.updated} out of ${d.spec.replicas} new replicas have been updated...\nerror: deployment "${name}" exceeded its progress deadline`, code: 1 };
        if (act === 'history') return table([['REVISION', 'IMAGE'], ...d.status.sets.slice().sort((a, b) => a.rev - b.rev).map((y) => [y.rev, y.template.spec.containers[0].image])]);
        if (act === 'undo') { const prev = d.status.sets.filter((y) => (f['to-revision'] ? y.rev === Number(f['to-revision']) : y.rev < d.status.rev)).sort((a, b) => b.rev - a.rev)[0] ?? fail('error: no rollout history found'); d.spec.template = structuredClone(prev.template); return `deployment.apps/${name} rolled back`; }
        if (act === 'restart') { (d.spec.template.metadata.annotations ??= {})['kubectl.kubernetes.io/restartedAt'] = w.now().toISOString(); return `deployment.apps/${name} restarted`; }
        if (act === 'pause' || act === 'resume') { d.spec.paused = act === 'pause'; return `deployment.apps/${name} ${act}d`; }
        return fail(`error: unknown rollout command ${act}`);
      }
      case 'set': {
        const [what, ...x] = r;
        if (!x[0]?.includes('/') && x.length < 2) fail(`error: kubectl set needs a resource and a name. Example: ${EXAMPLES.set}`);
        const ref = x[0].includes('/') ? x.shift() : `${x.shift()}/${x.shift()}`;
        const name = editDeploy(w, ns, ref, (cs) => {
          if (what === 'image') for (const kv of x) { const [c, img] = [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]; const hit = cs.filter((y) => c === '*' || y.name === c); if (!hit.length) fail(`error: unable to find container named "${c}"`); hit.forEach((y) => { y.image = img; }); }
          else if (what === 'env') for (const kv of x) { cs[0].env = (cs[0].env ?? []).filter((e) => e.name !== kv.replace(/-$/, '').split('=')[0]); if (kv.includes('=')) cs[0].env.push({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1) }); }
          else if (what === 'resources') { const p = (s) => Object.fromEntries(s.split(',').map((y) => y.split('='))); const res = structuredClone(cs[0].resources ?? {}); if (f.limits) res.limits = { ...res.limits, ...p(f.limits) }; if (f.requests) res.requests = { ...res.requests, ...p(f.requests) }; if (res.requests?.memory && res.limits?.memory && memMi(res.requests.memory) > memMi(res.limits.memory)) fail('The Deployment is invalid: resources.requests: must be less than or equal to memory limit'); cs[0].resources = res; }
          else fail(`error: kubectl set ${what} is not modelled`);
        });
        return `deployment.apps/${name} ${what === 'env' ? 'env' : what === 'image' ? 'image' : 'resource requirements'} updated`;
      }
      case 'expose': { const [, name] = splitRef(r); const d = items(w, 'Deployment', ns, name)[0]; const port = Number(f.port ?? d.spec.template.spec.containers[0].ports?.[0]?.containerPort) || fail('error: couldn\'t find port via --port flag or introspection'); const p = { port, targetPort: Number(f['target-port']) || port }; if (f.type === 'NodePort') p.nodePort = 30000 + (port % 2768); return create({ apiVersion: 'v1', kind: 'Service', metadata: { name: f.name ?? name }, spec: { ...(f.type ? { type: f.type } : {}), selector: d.spec.selector.matchLabels, ports: [p] } }); }
      case 'exec': {
        const cmd = tail.length ? tail : r.slice(1);
        const p = podFor(w, ns, r[0]);
        if (!/Running/.test(p.status)) fail(`error: cannot exec into a container in a ${p.status} pod; current state is not running`);
        return podExec(w, p, cmd, ['kubectl', 'exec', '-n', ns, p.name, '--']);
      }
      case 'run': {
        const name = r[0];
        const labels = Object.fromEntries((all.l ?? all.labels ?? []).flatMap((x) => String(x).split(',')).map((x) => x.split('=')));
        const cmd = tail.length ? tail : r.slice(1);
        if ((f.i || f.t || f.rm) && cmd.length) return podExec(w, { ns, name, labels, spec: { containers: [{ name }] } }, cmd, null);
        return applyObj(w, { apiVersion: 'v1', kind: 'Pod', metadata: { name, labels: { run: name, ...labels } }, spec: { containers: [{ name, image: f.image ?? fail('error: required flag(s) "image" not set'), ...(cmd.length ? { command: cmd } : {}) }] } }, ns);
      }
      case 'edit': { const [kd, name] = splitRef(r); const o = items(w, kindOf(kd), ns, name)[0]; const p = `/tmp/kubectl-edit-${name}.yaml`; w.fs.nodes[p] = { t: 'f', m: 0o600, o: w.user, c: yaml.dump(clean(o), { noRefs: true }) }; w.edit = { path: p, after: `kubectl apply -f ${p}` }; return `Opening ${kd}/${name}. Saving applies it to the cluster.`; }
      case 'patch': { const [kd, name] = splitRef(r); const o = items(w, kindOf(kd), ns, name)[0]; const p = loadYaml(f.p ?? f.patch ?? fail('error: must specify --patch'))[0]; const n = structuredClone(o); mergePatch(n, p); applyObj(w, n, ns); return `${short(o.kind)}/${name} patched`; }
      case 'label': { const [kd, name, ...kv] = splitRef(r); const kind = kindOf(kd); const o = kind === 'Node' ? k.nodes.find((n) => n.name === name) : items(w, kind, ns, name)[0]; const l = kind === 'Pod' || kind === 'Node' ? o.labels : (o.metadata.labels ??= {}); for (const x of kv) { if (x.endsWith('-')) { delete l[x.slice(0, -1)]; continue; } const [a, b] = x.split('='); if (a in l && l[a] !== b && !f.overwrite) fail(`error: '${a}' already has a value (${l[a]}), and --overwrite is false`); l[a] = b; } return `${short(kind)}/${name} labeled`; }
      case 'cordon': case 'uncordon': case 'drain': {
        const n = k.nodes.find((x) => x.name === r[0].replace('node/', '')) ?? fail(`Error from server (NotFound): nodes "${r[0]}" not found`);
        n.cordoned = verb !== 'uncordon';
        if (verb === 'drain') k.pods = k.pods.filter((p) => p.node !== n.name);
        return `node/${n.name} ${verb === 'uncordon' ? 'uncordoned' : verb === 'drain' ? 'drained' : 'cordoned'}`;
      }
      case 'taint': { const n = k.nodes.find((x) => x.name === r[1]) ?? fail('Error from server (NotFound): node not found'); if (r[2].endsWith('-')) delete n.taint; else { const m = /^([^=:]+)=?([^:]*):/.exec(r[2]) ?? fail(`error: invalid taint spec: ${r[2]}`); n.taint = { key: m[1], value: m[2] }; } return `node/${n.name} modified`; }
      case 'top': { if (kindOf(r[0]) === 'Node') return table([['NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...k.nodes.map((n) => [n.name, `${Math.round(usage(k, n.name).cpu * 0.6 + 80)}m`, `${Math.round(usage(k, n.name).mem * 0.7 + 420)}Mi`])]); return table([['NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...k.pods.filter((p) => p.ns === ns && p.status === 'Running').map((p) => [p.name, '12m', `${w.apps[p.spec.containers[0].image]?.mem ?? 24}Mi`])]); }
      case 'port-forward': { const [kd, name] = r[0].includes('/') ? r[0].split('/') : ['pod', r[0]]; let kind = kindOf(kd); let nm = name; if (kind === 'Deployment') { kind = 'Pod'; nm = podFor(w, ns, r[0]).name; } else items(w, kind, ns, name); const [a, b] = (r[1] ?? fail('error: TYPE/NAME and list of ports are required')).split(':').map(Number); k.forwards = k.forwards.filter((x) => x.local !== a); k.forwards.push({ local: a, remote: b ?? a, kind, name: nm, ns }); return `Forwarding from 127.0.0.1:${a} -> ${b ?? a}\n(Running in the background here. A real terminal would stay attached.)`; }
      default: return fail(`error: unknown command "${verb}" for "kubectl", or it is not modelled here. See kubectl help.`);
    }
  },
};

function podExec(w, p, cmd, nestArgv) {
  if (/^(\/bin\/)?(sh|bash)$/.test(cmd[0] ?? '') && cmd.length === 1) {
    if (!nestArgv) fail('Interactive throwaway pods are not modelled. Pass a command after --.');
    w.nest = { argv: nestArgv, label: p.name };
    return `You are now inside ${p.name}. Type exit to leave.`;
  }
  const files = {};
  for (const m of p.spec.containers[0].volumeMounts ?? []) { const v = (p.spec.volumes ?? []).find((x) => x.name === m.name); const cm = v?.configMap && get(w.k8s, 'ConfigMap', p.ns, v.configMap.name); for (const [a, b] of Object.entries(cm?.data ?? {})) files[`${m.mountPath}/${a}`] = b; }
  const child = w.child(files, { user: 'root', host: p.name, cwd: '/', env: { PATH: '/usr/bin:/bin', HOSTNAME: p.name, HOME: '/root', ...(p.env ?? {}) } });
  child.origin = { kind: 'pod', name: p.name, ns: p.ns, labels: p.labels };
  const r = child.runArgv(cmd.map((c, i) => (i ? c : c.replace(/^\/bin\//, ''))));
  if (r.code) r.err += `command terminated with exit code ${r.code}\n`;
  return r;
}

function mergePatch(o, p) {
  for (const [a, b] of Object.entries(p)) {
    if (b === null) delete o[a];
    else if (Array.isArray(b) && Array.isArray(o[a]) && b.every((x) => x?.name)) for (const x of b) { const t = o[a].find((y) => y.name === x.name); if (t) mergePatch(t, x); else o[a].push(x); }
    else if (b && typeof b === 'object' && !Array.isArray(b) && o[a] && typeof o[a] === 'object') mergePatch(o[a], b);
    else o[a] = b;
  }
}

function jsonpath(expr, root) {
  return expr.replace(/\{\.?([^}]*)\}/g, (m, p) => {
    let cur = [root];
    for (const t of p.match(/\[[^\]]+\]|(?:\\\.|[^.[])+/g) ?? []) {
      if (t === '[*]') cur = cur.flat();
      else if (t[0] === '[') cur = cur.map((c) => c?.[Number(t.slice(1, -1))]);
      else cur = cur.map((c) => c?.[t.replaceAll('\\.', '.')]);
    }
    return cur.filter((x) => x != null).map((x) => (typeof x === 'object' ? JSON.stringify(x) : x)).join(' ');
  });
}

const EXPLAIN = {
  pod: 'A Pod is the smallest unit Kubernetes runs: one or more containers sharing a network address.',
  deployment: 'A Deployment keeps a number of identical Pods running and replaces them gradually when the template changes.',
  service: 'A Service gives a stable name and address to whichever ready Pods match its selector.',
  ingress: 'An Ingress routes HTTP requests from outside the cluster to Services by host and path.',
  configmap: 'A ConfigMap holds plain configuration that Pods read as environment variables or files.',
  secret: 'A Secret holds sensitive values. Base64 is an encoding, not encryption, so limit who can read it.',
};
