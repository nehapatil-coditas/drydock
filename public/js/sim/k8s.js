// An API server of plain objects and a reconcile loop that behaves like the Deployment, ReplicaSet and Service controllers.
import { absent } from './guard.js';
import * as yaml from '../../vendor/js-yaml.mjs';
import { amount, cronDue, decode, explain, invalid, parseDocs, sameValue, toYaml, wordInvalid } from './manifest.js';
import { jsonpath, goTemplate, columns } from './template.js';
import * as make from './k8s-make.js';
import { describe, jobState, rows } from './k8s-print.js';
import { getopt } from './shell.js';
import { CmdError } from './vfs.js';
import { unified } from './git.js';
import { hash, table } from './util.js';
import { HUB, NGINX_ROOT, evalApp } from './apps.js';

const fail = (m, code = 1) => { const e = new CmdError(m, code); e.raw = true; throw e; };
const KINDS = {
  Pod: ['pods', 'pod', 'po'], Deployment: ['deployments', 'deployment', 'deploy'], ReplicaSet: ['replicasets', 'replicaset', 'rs'], Service: ['services', 'service', 'svc'],
  ConfigMap: ['configmaps', 'configmap', 'cm'], Secret: ['secrets', 'secret'], Namespace: ['namespaces', 'namespace', 'ns'], Node: ['nodes', 'node', 'no'], Ingress: ['ingresses', 'ingress', 'ing'],
  NetworkPolicy: ['networkpolicies', 'networkpolicy', 'netpol'], PersistentVolumeClaim: ['persistentvolumeclaims', 'persistentvolumeclaim', 'pvc'], Event: ['events', 'event', 'ev'], Endpoints: ['endpoints', 'ep'], EndpointSlice: ['endpointslices', 'endpointslice'],
  Job: ['jobs', 'job'], CronJob: ['cronjobs', 'cronjob', 'cj'], PersistentVolume: ['persistentvolumes', 'persistentvolume', 'pv'], StorageClass: ['storageclasses', 'storageclass', 'sc'],
};
// Real kinds that this site does not run.
const OTHER = {
  StatefulSet: ['apps/v1', 'statefulsets', 'sts'], DaemonSet: ['apps/v1', 'daemonsets', 'ds'], HorizontalPodAutoscaler: ['autoscaling/v2', 'horizontalpodautoscalers', 'hpa'], ServiceAccount: ['v1', 'serviceaccounts', 'sa'], ResourceQuota: ['v1', 'resourcequotas', 'quota'], LimitRange: ['v1', 'limitranges', 'limits'], ReplicationController: ['v1', 'replicationcontrollers', 'rc'],
  Role: ['rbac.authorization.k8s.io/v1', 'roles'], RoleBinding: ['rbac.authorization.k8s.io/v1', 'rolebindings'], ClusterRole: ['rbac.authorization.k8s.io/v1', 'clusterroles'], ClusterRoleBinding: ['rbac.authorization.k8s.io/v1', 'clusterrolebindings'], PodDisruptionBudget: ['policy/v1', 'poddisruptionbudgets', 'pdb'], IngressClass: ['networking.k8s.io/v1', 'ingressclasses'], EndpointSlice: ['discovery.k8s.io/v1', 'endpointslices'], PriorityClass: ['scheduling.k8s.io/v1', 'priorityclasses', 'pc'], CustomResourceDefinition: ['apiextensions.k8s.io/v1', 'customresourcedefinitions', 'crd'],
};
const notHere = (kind) => fail(`simulator: ${kind} is a real kind, but this site does not simulate it.`);
const API = { Deployment: 'apps/v1', ReplicaSet: 'apps/v1', Ingress: 'networking.k8s.io/v1', NetworkPolicy: 'networking.k8s.io/v1', Job: 'batch/v1', CronJob: 'batch/v1', StorageClass: 'storage.k8s.io/v1', EndpointSlice: 'discovery.k8s.io/v1' };
const CLUSTERED = new Set(['Namespace', 'Node', 'PersistentVolume', 'StorageClass']);
const kindOf = (s) => {
  const x = (s ?? '').toLowerCase().split('.')[0];
  const other = Object.keys(OTHER).find((k) => OTHER[k].includes(x) || k.toLowerCase() === x);
  return Object.keys(KINDS).find((k) => KINDS[k].includes(x)) ?? (other ? notHere(other) : fail(`error: the server doesn't have a resource type "${s}"`));
};
const plural = (k) => KINDS[k][0] + (API[k] ? '.' + API[k].split('/')[0] : '');
const short = (k) => k.toLowerCase() + (API[k] ? '.' + API[k].split('/')[0] : '');

export function newCluster(o = {}) {
  const nodes = o.nodes ?? [{ name: 'node-a', cpu: 2000, mem: 4096 }, { name: 'node-b', cpu: 2000, mem: 4096 }];
  return { ns: 'default', objs: {}, pods: [], events: [], forwards: [], n: 0, nodes: nodes.map((x) => ({ ready: true, labels: {}, ...x })), manifests: o.manifests ?? [], namespaces: ['default', 'kube-system', ...(o.namespaces ?? [])], ...(o.imagesExtra ? { imagesExtra: o.imagesExtra } : {}) };
}

const key = (kind, ns, name) => `${kind}/${CLUSTERED.has(kind) ? '' : ns}/${name}`;
const get = (k, kind, ns, name) => k.objs[key(kind, ns, name)];
const list = (k, kind, ns) => Object.values(k.objs).filter((o) => o.kind === kind && (!ns || o.metadata.namespace === ns));
// A selector as in a NetworkPolicy: every label and every expression must fit. An empty one fits everything.
const fits = (sel, labels = {}) => Object.entries(sel?.matchLabels ?? {}).every(([a, b]) => labels[a] === String(b)) && (sel?.matchExpressions ?? []).every((e) => ({ In: () => (e.values ?? []).includes(labels[e.key]), NotIn: () => !(e.values ?? []).includes(labels[e.key]), Exists: () => e.key in labels, DoesNotExist: () => !(e.key in labels) }[e.operator]?.() ?? false));
const match = (sel, labels) => !!sel && Object.entries(sel).every(([a, b]) => labels?.[a] === String(b));
const memMi = (s) => (s == null ? null : parseFloat(s) * ({ Ki: 1 / 1024, Mi: 1, Gi: 1024, M: 0.954, G: 954 }[/[A-Za-z]+$/.exec(s)?.[0]] ?? 1 / 1048576));
const cpuM = (s) => (s == null ? null : String(s).endsWith('m') ? parseFloat(s) : parseFloat(s) * 1000);

function event(k, ns, type, reason, obj, msg) {
  const e = k.events.find((x) => x.obj === obj && x.reason === reason && x.msg === msg);
  if (e) { e.count++; e.tick = k.now; return; }
  k.events.push({ ns, type, reason, obj, msg, count: 1, tick: k.now, first: k.now });
  if (k.events.length > 120) k.events.shift();
}

// ---- apply ------------------------------------------------------------------------------------

const DELETED = (kind, name, ns) => `${short(kind)} "${name}" deleted${CLUSTERED.has(kind) ? '' : ` from ${ns} namespace`}`;

// The files of a command, in order. A mistake in one of them does not stop the others.
export function readFiles(w, names, stdin, check = true) {
  const out = [];
  for (const x of names) {
    const p = w.path(x);
    if (x !== '-' && !w.fs.exists(p)) fail(`error: the path "${x}" does not exist`);
    const dir = x !== '-' && w.fs.isDir(p);
    for (const file of dir ? w.fs.list(p).filter((n) => /\.(ya?ml|json)$/.test(n)).map((n) => `${x.replace(/\/$/, '')}/${n}`) : [x]) {
      const name = file === '-' ? 'STDIN' : file;
      const text = file === '-' ? stdin ?? '' : w.fs.read(w.path(file));
      for (const d of parseDocs(text)) out.push({ file: name, ...(d.yaml ? { err: `error: error parsing ${name}: ${d.yaml}` } : checkKind(d.o, name, check)) });
    }
  }
  return out;
}
function checkKind(o, file, check) {
  const no = (m) => ({ err: `error: error validating "${file}": error validating data: ${m}; if you choose to ignore these errors, turn validation off with --validate=false` });
  const lost = (x) => !o[x] || typeof o[x] !== 'string';
  if (!o || typeof o !== 'object' || Array.isArray(o)) return check ? no('invalid object to validate') : { err: `error: unable to decode "${file}": json: cannot unmarshal ${Array.isArray(o) ? 'array' : typeof o} into Go value of type unstructured.detector` };
  if (check && (lost('kind') || lost('apiVersion'))) return no(lost('kind') && lost('apiVersion') ? '[apiVersion not set, kind not set]' : lost('kind') ? 'kind not set' : 'apiVersion not set');
  if (lost('kind')) return { err: `error: unable to decode "${file}": Object 'Kind' is missing in '${JSON.stringify(o)}'` };
  if (OTHER[o.kind]?.[0] === o.apiVersion) return { err: `simulator: ${o.kind} is a real kind, but this site does not simulate it.` };
  if (!KINDS[o.kind] || (API[o.kind] ?? 'v1') !== o.apiVersion) return { err: `error: resource mapping not found for name: "${o.metadata?.name ?? ''}" namespace: "${o.metadata?.namespace ?? ''}" from "${file}": no matches for kind "${o.kind}" in version "${o.apiVersion ?? ''}"\nensure CRDs are installed first` };
  if (['Node', 'Event', 'Endpoints', 'EndpointSlice', 'ReplicaSet', 'PersistentVolume', 'StorageClass'].includes(o.kind)) return { err: `simulator: creating a ${o.kind} is real Kubernetes, but this site does not simulate it.` };
  return { o };
}

const group = (kind) => { const v = API[kind] ?? 'v1'; return `Resource: "${v.includes('/') ? v : `/${v}`}, Resource=${KINDS[kind][0]}", GroupVersionKind: "${v.includes('/') ? v : `/${v}`}, Kind=${kind}"`; };
// The changes between two objects, as they are sent to the server.
const patchOf = (a, b) => { const out = {}; for (const k of [...new Set([...Object.keys(a ?? {}), ...Object.keys(b)])].sort()) { if (sameValue(a?.[k], b[k])) continue; const both = [a?.[k], b[k]].every((x) => x && typeof x === 'object' && !Array.isArray(x)); out[k] = k in b ? (both ? patchOf(a[k], b[k]) : b[k]) : null; } return out; };
const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
const POD_FIXED = 'spec: Forbidden: pod updates may not change fields other than `spec.containers[*].image`,`spec.initContainers[*].image`,`spec.activeDeadlineSeconds`,`spec.tolerations` (only additions to existing tolerations),`spec.terminationGracePeriodSeconds` (allow it to be set to 1 if it was previously negative)';

// Sends one object to the API server. how.file: where it comes from. how.create: it must not exist yet. how.declared: kubectl apply.
// The error has two texts, because kubectl words it differently when there are several.
function send(w, o, ns, how = {}) {
  const k = w.k8s;
  const from = how.file ? `error when ${how.verb ?? 'creating'} "${how.file}": ` : how.quick ?? '';
  const refuse = (reason, m, alone) => { const e = new CmdError(alone ?? `Error from server (${reason}): ${from}${m}`, 1); e.raw = true; e.many = `Error from server (${reason}): ${from}${m}`; throw e; };
  const { bad, idle } = decode(o);
  const strict = !how.loose;
  o = structuredClone(o);
  o.metadata ??= {};
  const space = CLUSTERED.has(o.kind) ? undefined : o.metadata.namespace ?? ns;
  const name = o.metadata.name;
  if (!name) { if (how.declared) fail(`error: error when retrieving current configuration of:\n${group(o.kind)}\nName: "", Namespace: "${space ?? ''}"\nfrom server for: "${how.file}": resource name may not be empty`); if (!bad) refuse('Invalid', `${o.kind} "" is invalid: metadata.name: Required value: name or generateName is required`, `The ${o.kind} "" is invalid: metadata.name: Required value: name or generateName is required`); }
  const id = key(o.kind, space, name);
  const old = o.kind === 'Pod' ? k.pods.find((p) => p.ns === space && p.name === name) : o.kind === 'Namespace' ? (k.namespaces.includes(name) ? { spec: {} } : undefined) : k.objs[id];
  if (bad && (strict || !/strict decoding/.test(bad))) {
    if (!old || how.create) refuse('BadRequest', bad);
    const last = `${JSON.stringify(sortKeys({ ...o, metadata: { annotations: {}, ...o.metadata, namespace: space } }))}\n`;
    const patch = { metadata: { annotations: { 'kubectl.kubernetes.io/last-applied-configuration': last } }, ...patchOf({ spec: old.spec, data: old.data }, { spec: o.spec ?? old.spec, data: o.data ?? old.data }) };
    refuse('BadRequest', '', `Error from server (BadRequest): error when applying patch:\n${JSON.stringify(patch)}\nto:\n${group(o.kind)}\nName: "${name}", Namespace: "${space ?? ''}"\nfor: "${how.file}": error when patching "${how.file}": ${bad}`);
  }
  if (old && how.create) refuse('AlreadyExists', `${plural(o.kind)} "${name}" already exists`, how.quick ? `error: ${how.quick}${plural(o.kind)} "${name}" already exists` : undefined);
  if (space && !k.namespaces.includes(space)) refuse('NotFound', `namespaces "${space}" not found`, how.quick ? `error: ${how.quick}namespaces "${space}" not found` : undefined);
  if (o.kind === 'Secret' && o.stringData) { o.data = { ...o.data, ...Object.fromEntries(Object.entries(o.stringData).map(([a, b]) => [a, btoa(b)])) }; delete o.stringData; }
  const wrong = invalid(o, old && o.kind !== 'Pod' ? old : null);
  if (wrong.length) refuse('Invalid', `${o.kind} "${name}" is invalid: ${wrong.length > 1 ? `[${wrong.map((x) => x.join(': ')).join(', ')}]` : wrong[0].join(': ')}`, wordInvalid(o.kind, name, wrong));
  if (how.dry) return { text: `${short(o.kind)}/${name} ${old ? 'configured' : 'created'}`, idle };
  if (space) o.metadata.namespace = space; else delete o.metadata.namespace;
  k.applied ??= {};
  k.born ??= {};
  const warn = old && how.declared && !k.applied[id] && o.kind !== 'Namespace' ? `Warning: resource ${KINDS[o.kind][0]}/${name} is missing the kubectl.kubernetes.io/last-applied-configuration annotation which is required by kubectl apply. kubectl apply should only be used on resources created declaratively by either kubectl create --save-config or kubectl apply. The missing annotation will be patched automatically.` : '';
  if (how.declared) k.applied[id] = true;
  let same = true;
  if (o.kind === 'Pod') {
    if (old) {
      const images = (sp) => ({ ...sp, containers: sp.containers.map((c) => ({ ...c, image: '' })) });
      if (!sameValue(images(old.spec), images(o.spec))) refuse('Invalid', `Pod "${name}" is invalid: ${POD_FIXED}`, `The Pod "${name}" is invalid: ${POD_FIXED}\nsimulator: the real message also prints both versions of the Pod.`);
      same = sameValue(old.spec, o.spec) && sameValue(old.labels, o.metadata.labels ?? {});
      if (!sameValue(old.spec, o.spec)) { old.restarts++; delete old.ran; }
      Object.assign(old, { spec: o.spec, labels: o.metadata.labels ?? {} });
    } else k.pods.push(mkPod(w, { ns: space, name, labels: o.metadata.labels ?? {}, spec: o.spec }));
  } else if (o.kind === 'Namespace') { if (!old) k.namespaces.push(name); } else {
    if (o.kind === 'Deployment') { o.spec.replicas ??= old?.spec.replicas ?? 1; o.status = old?.status ?? { rev: 0, sets: [] }; }
    if (o.kind === 'Service') for (const p of o.spec.ports ?? []) if (o.spec.type === 'NodePort') p.nodePort ??= old?.spec.ports.find((x) => x.port === p.port)?.nodePort ?? 30000 + (p.port % 2768);
    if (o.kind === 'Job') o.status = old?.status ?? { ok: 0, bad: 0 };
    if (o.kind === 'CronJob') o.status = old?.status ?? { seen: w.tick, last: null };
    if (o.kind === 'PersistentVolumeClaim') { o.spec.storageClassName ??= old?.spec.storageClassName ?? 'standard'; if (old?.pv) o.pv = old.pv; }
    if (how.owner) o.owner = how.owner;
    same = sameValue({ ...old, status: 0, owner: 0 }, { ...o, status: 0, owner: 0 });
    if (!old || !same) k.objs[id] = o;
  }
  if (!old) k.born[id] = w.tick;
  return { text: `${short(o.kind)}/${name} ${!old ? 'created' : same && !warn ? 'unchanged' : 'configured'}`, warn, idle };
}
export const applyObj = (w, o, ns, how) => send(w, o, ns, how).text;

const mkPod = (w, p) => ({ restarts: 0, born: w.tick, ip: `10.244.${1 + (w.k8s.n % 3)}.${10 + (w.k8s.n++ % 200)}`, status: 'Pending', ready: false, logs: [], node: null, ...p });

export function loadYaml(text) {
  try { return yaml.loadAll(text, null, { json: true }).filter(Boolean).flatMap((o) => (o.kind === 'List' ? o.items : [o])); } catch (e) { return fail(`error: unable to parse "${text}": yaml: ${e.reason ?? e.message}`); }
}

// ---- controllers ------------------------------------------------------------------------------

function envOf(w, ns, c) {
  const env = {};
  for (const f of c.envFrom ?? []) {
    const kind = f.configMapRef ? 'ConfigMap' : 'Secret';
    const name = (f.configMapRef ?? f.secretRef)?.name;
    const o = get(w.k8s, kind, ns, name);
    if (!o) return { err: `${kind.toLowerCase()} "${name}" not found` };
    for (const [a, b] of Object.entries(o.data ?? {})) env[a] = kind === 'Secret' ? decodeSecret(b) : String(b);
  }
  for (const e of c.env ?? []) {
    const r = e.valueFrom?.configMapKeyRef ?? e.valueFrom?.secretKeyRef;
    if (!r) { env[e.name] = e.value ?? ''; continue; }
    const kind = e.valueFrom.configMapKeyRef ? 'ConfigMap' : 'Secret';
    const o = get(w.k8s, kind, ns, r.name);
    if (!o) return { err: `${kind.toLowerCase()} "${r.name}" not found` };
    if (!(r.key in (o.data ?? {}))) return { err: `couldn't find key ${r.key} in ${kind} ${ns}/${r.name}` };
    env[e.name] = kind === 'Secret' ? decodeSecret(o.data[r.key]) : String(o.data[r.key]);
  }
  return { env };
}
export const decodeSecret = (b) => { try { return atob(b); } catch { return b; } };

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
    if (pvc && !get(w.k8s, 'PersistentVolumeClaim', ns, pvc).pv) return bad('Pending', 'FailedScheduling', 'pod has unbound immediate PersistentVolumeClaims');
    const sec = v.secret?.secretName;
    if (sec && !get(w.k8s, 'Secret', ns, sec)) return bad('ContainerCreating', 'FailedMount', `MountVolume.SetUp failed for volume "${v.name}" : secret "${sec}" not found`);
    const cm = v.configMap?.name;
    if (cm && !get(w.k8s, 'ConfigMap', ns, cm)) return bad('ContainerCreating', 'FailedMount', `MountVolume.SetUp failed for volume "${v.name}" : configmap "${cm}" not found`);
  }
  const none = spec.containers.find((x) => !imageInfo(w, x.image));
  if (none) return bad('ImagePullBackOff', 'Failed', `Failed to pull image "${none.image}": manifest unknown: not found`);
  const info = imageInfo(w, c.image);
  const { env, err } = envOf(w, ns, c);
  if (err) return bad('CreateContainerConfigError', 'Failed', `Error: ${err}`);
  const a = info.app ?? {};
  const limit = memMi(c.resources?.limits?.memory);
  if (a.mem && limit != null && limit < a.mem) return bad('CrashLoopBackOff', 'BackOff', 'Back-off restarting failed container', { exit: 137, term: 'OOMKilled', logs: [...(a.logs ?? ['starting']), 'loading catalog into memory'] });
  let port = a.port;
  let logs = a.logs ?? [];
  let body = a.body;
  const reach = (h, prt) => { const r = findService(w, h, ns); return !!r && r.eps.length > 0 && r.port(prt) != null; };
  // A container that ends: its command runs once, and what it printed is kept.
  const finished = ({ logs, code }) => {
    const again = p.job ? spec.restartPolicy === 'OnFailure' && code : (spec.restartPolicy ?? 'Always') === 'Always' || (spec.restartPolicy === 'OnFailure' && code);
    return again ? bad('CrashLoopBackOff', 'BackOff', `Back-off restarting failed container ${c.name} in pod ${p.name}_${ns}`, { exit: code, term: code ? 'Error' : 'Completed', logs }) : bad(code ? 'Error' : 'Completed', '', '', { exit: code, term: code ? 'Error' : 'Completed', logs });
  };
  let code;
  if (info.app) {
    for (const n of a.needs ?? []) if (!env[n]) return bad('CrashLoopBackOff', 'BackOff', 'Back-off restarting failed container', { exit: 1, term: 'Error', logs: [`FATAL: environment variable ${n} is required`] });
    for (const n of a.urls ?? []) { const u = /:\/\/(?:[^@/]*@)?([\w.-]+)(?::(\d+))?/.exec(env[n] ?? ''); if (!u || !reach(u[1], Number(u[2] ?? 80))) return bad('CrashLoopBackOff', 'BackOff', 'Back-off restarting failed container', { exit: 1, term: 'Error', logs: [`connecting to ${n}=${env[n] ?? ''}`, `FATAL: dial tcp ${u?.[1] ?? '?'}:${u?.[2] ?? 80}: no route to host or name does not resolve`] }); }
    if (a.portEnv && env[a.portEnv]) port = Number(env[a.portEnv]);
    if (a.once) return finished({ logs, code: 0 });
  } else {
    const im = info.img;
    const line = c.command || c.args ? [...(c.command ?? []), ...(c.args ?? [])] : im?.config.cmd;
    const nap = p.job && line?.[0] === 'sleep' ? Number(line[1]) : null;
    if (nap != null && (w.tick - p.born) * 20 >= nap) return finished({ logs: [], code: 0 });
    const r = evalApp({ app: im ? im.app : info.hub.app, files: im ? Object.fromEntries(Object.entries(im.files).map(([x, v]) => [x, v.c ?? v])) : {}, cmd: line, env, workdir: im?.config.workdir, reach });
    if (!r.ok && r.oneShot && line?.length && !/^(node|npm|python3?)$/.test(line[0])) {
      if (/^while (true|:)/.test(line.at(-1))) return { status: 'Running', ready: true, logs: [], env };
      p.ran ??= runOnce(w, p, line, env);
      return finished(p.ran);
    }
    if (!r.ok) return r.code || !r.oneShot ? bad('CrashLoopBackOff', 'BackOff', 'Back-off restarting failed container', { exit: r.code, term: r.code ? 'Error' : 'Completed', logs: r.logs }) : bad(p.owner ? 'CrashLoopBackOff' : 'Completed', 'Completed', '', { exit: 0, term: 'Completed', logs: r.logs });
    ({ port, logs } = r);
    if (r.app === 'nginx') {
      const { files, mounts } = podFiles(w, p);
      const page = files[`${NGINX_ROOT}/index.html`];
      const covered = mounts.some((m) => m.path === NGINX_ROOT);
      body = page ?? (covered ? '<html>\n<head><title>403 Forbidden</title></head>\n<body>\n<center><h1>403 Forbidden</h1></center>\n<hr><center>nginx/1.27.5</center>\n</body>\n</html>\n' : '<h1>Welcome to nginx!</h1>\n');
      if (page == null && covered) code = 403;
    } else body = r.body ?? 'ok\n';
  }
  const probe = (pr) => {
    if (!pr) return null;
    const h = pr.httpGet ?? pr.tcpSocket;
    if (!h) return null;
    const prt = typeof h.port === 'string' ? c.ports?.find((x) => x.name === h.port)?.containerPort : h.port;
    if (prt !== port) return `dial tcp ${p.ip}:${prt}: connect: connection refused`;
    if (pr.httpGet && a.paths && !a.paths.includes(h.path ?? '/')) return 'HTTP probe failed with statuscode: 404';
    if (pr.httpGet && code) return `HTTP probe failed with statuscode: ${code}`;
    if (a.boot && (pr.initialDelaySeconds ?? 0) + (pr.periodSeconds ?? 10) * (pr.failureThreshold ?? 3) < a.boot && pr === c.livenessProbe && !c.startupProbe) return `Get "http://${p.ip}:${prt}${h.path ?? '/'}": context deadline exceeded`;
    return null;
  };
  const live = probe(c.livenessProbe);
  if (live) return bad('CrashLoopBackOff', 'Unhealthy', `Liveness probe failed: ${live}`, { exit: 137, term: 'Error', logs, probe: true });
  const rd = probe(c.readinessProbe);
  if (rd) return { status: 'Running', ready: false, reason: 'Unhealthy', msg: `Readiness probe failed: ${rd}`, logs, port, body, code };
  return { status: 'Running', ready: true, logs, port, body, env, code };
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

export const usage = (k, node) => k.pods.filter((p) => p.node === node).reduce((a, p) => ({ cpu: a.cpu + (p.req?.cpu ?? 0), mem: a.mem + (p.req?.mem ?? 0), pods: a.pods + 1 }), { cpu: 0, mem: 0, pods: 0 });

function settle(w, p) {
  const k = w.k8s;
  if (p.over) return;
  if (p.node && !k.nodes.find((n) => n.name === p.node)?.ready) p.node = null;
  if (!p.node) {
    const err = schedule(w, p);
    if (err) { Object.assign(p, { status: 'Pending', ready: false, reason: 'FailedScheduling', msg: err }); event(k, p.ns, 'Warning', 'FailedScheduling', `pod/${p.name}`, err); return; }
  }
  const was = p.ready;
  const o = outcome(w, p);
  if (o.status === 'CrashLoopBackOff' && p.tick !== w.tick) p.restarts += p.restarts ? 1 : 2;
  p.tick = w.tick;
  Object.assign(p, { reason: null, msg: null, exit: null, term: null, port: null, body: null, code: null, probe: false }, o);
  if (['Completed', 'Error'].includes(o.status)) p.over = true;
  if (o.msg) event(k, p.ns, 'Warning', o.reason, `pod/${p.name}`, o.msg);
  else if (o.ready && !was) event(k, p.ns, 'Normal', 'Started', `pod/${p.name}`, `Started container ${p.spec.containers[0].name}`);
}

export function reconcile(w) {
  const k = w.k8s;
  if (k.manifests?.length) { const m = k.manifests; k.manifests = []; for (const t of m) for (const o of loadYaml(t)) applyObj(w, o, 'default', { declared: true, file: 'manifest' }); }
  k.now = w.tick;
  k.pods = k.pods.filter((p) => k.namespaces.includes(p.ns) && !(k.nodes.find((n) => n.name === p.node && !n.ready) && p.owner));
  // Pods may depend on each other through Services, so run until nothing changes.
  for (let pass = 0; pass < 6; pass++) {
    const before = snapshot(k);
    for (const d of list(k, 'Deployment')) reconcileDeployment(w, d);
    for (const c of list(k, 'PersistentVolumeClaim')) bind(w, c);
    for (const c of list(k, 'CronJob')) runCron(w, c);
    for (const j of list(k, 'Job')) runJob(w, j);
    for (const p of k.pods) settle(w, p);
    if (snapshot(k) === before) break;
  }
}
// ---- storage and one-time work

// Gives a claim its volume. A class that nobody provides leaves it waiting.
function bind(w, c) {
  const k = w.k8s;
  const { name, namespace: ns } = c.metadata;
  const used = k.pods.some((p) => p.ns === ns && (p.spec.volumes ?? []).some((v) => v.persistentVolumeClaim?.claimName === name));
  if (c.term && !used) { delete k.objs[key('PersistentVolumeClaim', ns, name)]; delete k.disks?.[c.pv]; return; }
  if (c.pv) return;
  if (c.spec.storageClassName !== 'standard') { event(k, ns, 'Warning', 'ProvisioningFailed', `persistentvolumeclaim/${name}`, `storageclass.storage.k8s.io "${c.spec.storageClassName}" not found`); return; }
  const h = hash(`${ns}/${name}/${w.tick}`);
  c.pv = `pvc-${h.slice(0, 8)}-${h.slice(1, 5)}-4${h.slice(2, 5)}-a${h.slice(3, 6)}-${h.slice(0, 12)}`;
  (k.disks ??= {})[c.pv] = {};
  event(k, ns, 'Normal', 'ProvisioningSucceeded', `persistentvolumeclaim/${name}`, `Successfully provisioned volume ${c.pv}`);
}

function runJob(w, j) {
  const k = w.k8s;
  const st = j.status;
  const { name, namespace: ns } = j.metadata;
  const mine = k.pods.filter((p) => p.job && p.owner === name && p.ns === ns);
  st.ok = mine.filter((p) => p.status === 'Completed').length;
  const loops = mine.filter((p) => p.status === 'CrashLoopBackOff');
  st.bad = mine.filter((p) => p.status === 'Error').length;
  if (st.done || st.dead) return;
  const limit = j.spec.backoffLimit ?? 6;
  if (st.ok >= (j.spec.completions ?? 1)) { st.done = true; st.end = w.tick; event(k, ns, 'Normal', 'Completed', `job/${name}`, 'Job completed'); return; }
  if (st.bad > limit || loops.some((p) => p.restarts > limit)) { st.dead = true; k.pods = k.pods.filter((p) => !loops.includes(p)); event(k, ns, 'Warning', 'BackoffLimitExceeded', `job/${name}`, 'Job has reached the specified backoff limit'); return; }
  // After a failure the next try comes one tick later.
  if (st.bad && mine.some((p) => p.status === 'Error' && p.born === w.tick)) return;
  const active = mine.filter((p) => !['Completed', 'Error'].includes(p.status)).length;
  for (let i = active; i < Math.min(j.spec.parallelism ?? 1, (j.spec.completions ?? 1) - st.ok); i++) {
    const pod = `${name}-${hash(`${name}${k.n}${w.tick}`).slice(0, 5)}`;
    k.pods.push(mkPod(w, { ns, owner: name, job: true, name: pod, labels: { ...j.spec.template.metadata?.labels, 'batch.kubernetes.io/job-name': name, 'job-name': name }, spec: j.spec.template.spec }));
    event(k, ns, 'Normal', 'SuccessfulCreate', `job/${name}`, `Created pod: ${pod}`);
  }
}

const jobsOf = (k, c) => list(k, 'Job', c.metadata.namespace).filter((j) => j.owner === c.metadata.name);
function dropJob(k, j) { delete k.objs[key('Job', j.metadata.namespace, j.metadata.name)]; k.pods = k.pods.filter((p) => !(p.job && p.owner === j.metadata.name && p.ns === j.metadata.namespace)); }
function runCron(w, c) {
  const k = w.k8s;
  const { name, namespace: ns } = c.metadata;
  const at = (tick) => new Date(w.now().getTime() - (w.tick - tick) * 20000);
  let due = null;
  for (let t = Math.max(c.status.seen, w.tick - 4400) + 1; t <= w.tick; t++) if (at(t).getUTCMinutes() !== at(t - 1).getUTCMinutes() && cronDue(c.spec.schedule, at(t))) due = t;
  c.status.seen = w.tick;
  if (due != null && !c.spec.suspend) {
    c.status.last = due;
    const job = `${name}-${Math.floor(at(due).getTime() / 60000)}`;
    applyObj(w, { apiVersion: 'batch/v1', kind: 'Job', metadata: { name: job, ...(c.spec.jobTemplate.metadata?.labels ? { labels: c.spec.jobTemplate.metadata.labels } : {}) }, spec: structuredClone(c.spec.jobTemplate.spec) }, ns, { owner: name });
    event(k, ns, 'Normal', 'SuccessfulCreate', `cronjob/${name}`, `Created job ${job}`);
  }
  for (const [state, keep] of [['Complete', c.spec.successfulJobsHistoryLimit ?? 3], ['Failed', c.spec.failedJobsHistoryLimit ?? 1]]) jobsOf(k, c).filter((j) => jobState(j) === state).slice(0, -keep || undefined).forEach((j) => dropJob(k, j));
}

// What a container sees in its files: what was written into it, and the volumes on top.
function podFiles(w, p) {
  const k = w.k8s;
  const files = { ...p.layer };
  const mounts = [];
  for (const m of p.spec.containers[0]?.volumeMounts ?? []) {
    const v = (p.spec.volumes ?? []).find((x) => x.name === m.name);
    if (!v) continue;
    const path = m.mountPath.replace(/\/$/, '');
    for (const f of Object.keys(files)) if (f.startsWith(`${path}/`)) delete files[f];
    const claim = v.persistentVolumeClaim && get(k, 'PersistentVolumeClaim', p.ns, v.persistentVolumeClaim.claimName);
    const store = claim ? (k.disks?.[claim.pv] ?? {}) : v.emptyDir !== undefined ? ((p.empty ??= {})[v.name] ??= {}) : null;
    const o = v.configMap ? get(k, 'ConfigMap', p.ns, v.configMap.name) : v.secret ? get(k, 'Secret', p.ns, v.secret.secretName) : null;
    for (const [a, b] of Object.entries(store ?? o?.data ?? {})) files[`${path}/${a}`] = v.secret ? decodeSecret(b) : String(b);
    mounts.push({ path, store });
  }
  return { files, mounts };
}
// A small computer that stands for the container. What the command writes is kept in the volume or in the Pod.
function inside(w, p, env, run) {
  const { files, mounts } = podFiles(w, p);
  const image = p.spec.containers[0]?.image ?? '';
  const seed = { ...(/^nginx(:|$)/.test(image) && !mounts.some((m) => m.path === NGINX_ROOT) ? { [`${NGINX_ROOT}/index.html`]: '<h1>Welcome to nginx!</h1>\n' } : {}), ...files };
  for (const m of mounts) if (!Object.keys(seed).some((f) => f.startsWith(`${m.path}/`))) seed[m.path] = null;
  const child = w.child(seed, { user: 'root', host: p.name, cwd: '/', env: { PATH: '/usr/bin:/bin', HOSTNAME: p.name, HOME: '/root', ...env } });
  child.origin = { kind: 'pod', name: p.name, ns: p.ns, labels: p.labels };
  const before = new Set(Object.keys(child.fs.nodes));
  const r = w.keepPlace(child, run);
  const layer = { ...p.layer };
  const now = {};
  for (const m of mounts) now[m.path] = {};
  for (const [f, x] of Object.entries(child.fs.nodes)) {
    if (x.t !== 'f') continue;
    const m = mounts.find((y) => f.startsWith(`${y.path}/`));
    if (m) now[m.path][f.slice(m.path.length + 1)] = x.c; else if (!before.has(f) || (f in seed && seed[f] !== x.c) || f in layer) layer[f] = x.c;
  }
  for (const m of mounts) if (m.store) { for (const f of Object.keys(m.store)) delete m.store[f]; Object.assign(m.store, now[m.path]); }
  p.layer = layer;
  return r;
}
const runOnce = (w, p, line, env) => { const r = inside(w, p, env, (child) => child.runArgv(line)); return { logs: `${r.out}${r.err}`.replace(/\n$/, '').split('\n').filter((x, i, a) => x || a.length > 1), code: r.code }; };

const snapshot = (k) => k.pods.map((p) => p.name + p.status + p.ready + p.node).join() + list(k, 'Job').map((j) => j.status.ok + jobState(j)).join();

function reconcileDeployment(w, d) {
  const k = w.k8s;
  const { name, namespace: ns } = d.metadata;
  const h = hash(JSON.stringify(d.spec.template)).slice(0, 9);
  const st = d.status;
  let cur = st.sets.find((s) => s.h === h);
  if (!cur) st.sets.push(cur = { h, template: structuredClone(d.spec.template), rev: 0, since: w.tick });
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
export const target = (sp, pod) => { const t = sp.targetPort ?? sp.port; return typeof t === 'string' ? pod?.spec.containers[0].ports?.find((x) => x.name === t)?.containerPort ?? null : t; };

function allowed(w, from, to, port) {
  const pol = list(w.k8s, 'NetworkPolicy', to.ns).filter((n) => fits(n.spec.podSelector, to.labels) && (n.spec.policyTypes ?? ['Ingress']).includes('Ingress'));
  if (!pol.length) return true;
  const open = (r) => !r.ports?.length || r.ports.some((p) => { if ((p.protocol ?? 'TCP') !== 'TCP') return false; if (p.port == null) return true; const n = typeof p.port === 'string' ? target({ targetPort: p.port }, to) : p.port; return p.endPort ? port >= n && port <= p.endPort : n === port; });
  return pol.some((n) => (n.spec.ingress ?? []).some((r) => open(r) && (!r.from?.length || r.from.some((f) => f.podSelector && !f.namespaceSelector && from && from.ns === to.ns && fits(f.podSelector, from.labels)))));
}

function hitService(w, r, port, from, host) {
  const refused = { err: `Failed to connect to ${host} port ${port}: Connection refused`, exit: 7 };
  if (!r.s.spec.ports.some((x) => x.port === port)) return { err: `Failed to connect to ${host} port ${port}: Connection timed out`, exit: 28 };
  if (!r.eps.length) return refused;
  const pod = r.eps[w.tick % r.eps.length];
  if (!allowed(w, from, pod, r.port(port))) return { err: `Failed to connect to ${host} port ${port}: Connection timed out`, exit: 28 };
  if (r.port(port) !== pod.port) return refused;
  return { code: pod.code ?? 200, body: pod.body ?? 'ok\n' };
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

// The address of the ingress controller.
const INGRESS_IP = '192.0.2.10';
const page = (t) => `<html>\n<head><title>${t}</title></head>\n<body>\n<center><h1>${t}</h1></center>\n<hr><center>nginx</center>\n</body>\n</html>\n`;
const NOT_FOUND = page('404 Not Found');
export function k8sHttp(w, req, origin) {
  if (!w.k8s) return null;
  if (origin.kind === 'pod') {
    const self = w.k8s.pods.find((p) => p.name === origin.name && p.ns === origin.ns) ?? { ns: origin.ns, labels: origin.labels ?? {} };
    if (req.host === 'localhost' || req.host === '127.0.0.1') return self.port === req.port ? { code: self.code ?? 200, body: self.body ?? 'ok\n' } : { err: `Failed to connect to ${req.host} port ${req.port}: Connection refused`, exit: 7 };
    const direct = w.k8s.pods.find((p) => p.ip === req.host);
    if (direct) return !allowed(w, self, direct, req.port) ? { err: `Failed to connect to ${req.host} port ${req.port}: Connection timed out`, exit: 28 } : direct.port === req.port ? { code: direct.code ?? 200, body: direct.body ?? 'ok\n' } : { err: `Failed to connect to ${req.host} port ${req.port}: Connection refused`, exit: 7 };
    const r = findService(w, req.host, self.ns);
    return r ? hitService(w, r, req.port, self, req.host) : { err: `Could not resolve host: ${req.host}`, exit: 6 };
  }
  if (origin.kind) return null;
  const local = req.host === 'localhost' || req.host === '127.0.0.1';
  const fw = local && w.k8s.forwards.find((f) => f.local === req.port);
  if (fw) {
    if (fw.kind === 'Service') { const r = findService(w, fw.name, fw.ns); return r?.eps.length ? (r.port(fw.remote) === r.eps[0].port ? { code: r.eps[0].code ?? 200, body: r.eps[0].body ?? 'ok\n' } : { err: 'Empty reply from server', exit: 52 }) : { err: 'Empty reply from server', exit: 52 }; }
    const p = w.k8s.pods.find((x) => x.name === fw.name);
    return p?.port === fw.remote ? { code: p.code ?? 200, body: p.body ?? 'ok\n' } : { err: 'Empty reply from server', exit: 52 };
  }
  const node = w.k8s.nodes.some((n) => n.name === req.host) || local;
  const np = node && list(w.k8s, 'Service').find((s) => s.spec.type === 'NodePort' && s.spec.ports.some((p) => p.nodePort === req.port));
  if (np) return hitService(w, findService(w, np.metadata.name, np.metadata.namespace), np.spec.ports.find((p) => p.nodePort === req.port).port, null, req.host);
  const host = req.from.headers?.host ?? req.host;
  for (const ing of list(w.k8s, 'Ingress')) for (const r of ing.spec.rules ?? []) if ((r.host === host || (!r.host && host === INGRESS_IP)) && [80, 443].includes(req.port)) {
    const path = (r.http?.paths ?? []).filter((p) => (p.pathType === 'Exact' ? req.path === p.path : `${req.path}/`.startsWith(p.path.endsWith('/') ? p.path : `${p.path}/`))).sort((a, b) => b.path.length - a.path.length)[0];
    if (!path) return { code: 404, body: NOT_FOUND };
    const b = path.backend.service;
    const sv = findService(w, b.name, ing.metadata.namespace);
    const res = sv ? hitService(w, sv, b.port.number ?? sv.s.spec.ports.find((p) => p.name === b.port.name)?.port, { ns: 'ingress', labels: {} }, b.name) : null;
    return !res || res.err ? { code: 503, body: page('503 Service Temporarily Unavailable') } : res;
  }
  return null;
}

// ---- kubectl ----------------------------------------------------------------------------------

export const readyOf = (k, d) => { const ps = k.pods.filter((p) => p.deploy === d.metadata.name && p.ns === d.metadata.namespace); const h = hash(JSON.stringify(d.spec.template)).slice(0, 9); return { ps, ready: ps.filter((p) => p.ready).length, updated: ps.filter((p) => p.owner.endsWith(h)).length }; };
const podObj = (p) => ({ apiVersion: 'v1', kind: 'Pod', metadata: { name: p.name, namespace: p.ns, labels: p.labels }, spec: { ...p.spec, nodeName: p.node }, status: { phase: { Completed: 'Succeeded', Error: 'Failed' }[p.status] ? { Completed: 'Succeeded', Error: 'Failed' }[p.status] : p.status === 'Pending' || /Image|Config|Creating/.test(p.status) ? 'Pending' : 'Running', podIP: p.ip, containerStatuses: [{ name: p.spec.containers[0].name, ready: p.ready, restartCount: p.restarts, ...(p.term ? { lastState: { terminated: { exitCode: p.exit, reason: p.term } } } : {}) }] } });
const clean = (o) => { const c = structuredClone(o); if (c.kind === 'Deployment') c.status = { replicas: c.spec.replicas }; if (c.kind === 'Job') c.status = { succeeded: c.status.ok, failed: c.status.bad, ...(c.status.done ? { conditions: [{ type: 'Complete', status: 'True' }] } : {}) }; if (c.kind === 'CronJob') c.status = {}; if (c.kind === 'PersistentVolumeClaim') { c.status = { phase: c.pv ? 'Bound' : 'Pending' }; if (c.pv) c.spec.volumeName = c.pv; delete c.pv; } delete c.owner; return c; };

function items(w, kind, ns, name, sel) {
  if (name === '') fail('error: arguments in resource/name form must have a single resource and name');
  const k = w.k8s;
  let r;
  if (kind === 'Pod') r = k.pods.filter((p) => !ns || p.ns === ns);
  else if (kind === 'Node') r = k.nodes.map((n) => ({ kind, metadata: { name: n.name, labels: { 'kubernetes.io/hostname': n.name, ...n.labels } }, ...n }));
  else if (kind === 'Namespace') r = k.namespaces.map((n) => ({ apiVersion: 'v1', kind, metadata: { name: n } }));
  else if (kind === 'PersistentVolume') r = list(k, 'PersistentVolumeClaim').filter((c) => c.pv).map((c) => ({ ...c, pv: c.pv }));
  else if (kind === 'StorageClass') r = [{ apiVersion: 'storage.k8s.io/v1', kind, metadata: { name: 'standard' }, provisioner: 'k8s.io/minikube-hostpath' }];
  else if (kind === 'Event') r = k.events.filter((e) => !ns || e.ns === ns);
  else if (kind === 'Endpoints') r = list(k, 'Service', ns);
  else if (kind === 'EndpointSlice') r = list(k, 'Service', ns).map((s) => ({ ...s, kind, metadata: { ...s.metadata, name: `${s.metadata.name}-${hash(s.metadata.name).slice(0, 5)}`, labels: { 'kubernetes.io/service-name': s.metadata.name } } }));
  else if (kind === 'ReplicaSet') r = list(k, 'Deployment', ns).flatMap((d) => d.status.sets.map((s) => { const ps = k.pods.filter((p) => p.owner === `${d.metadata.name}-${s.h}`); return { kind, metadata: { name: `${d.metadata.name}-${s.h}`, namespace: d.metadata.namespace, labels: s.template.metadata.labels }, since: s.since, n: ps.length, ready: ps.filter((p) => p.ready).length }; }));
  else r = list(k, kind, ns);
  const nm = (o) => (kind === 'PersistentVolume' ? o.pv : o.metadata?.name ?? o.name);
  if (name) r = r.filter((o) => nm(o) === name);
  // The server answers in the order of the names.
  if (kind !== 'Event') r = [...r].sort((a, b) => { const [x, y] = [a, b].map((o) => `${o.metadata?.namespace ?? o.ns ?? ''}/${nm(o)}`); return x < y ? -1 : x > y ? 1 : 0; });
  if (sel) { const s = Object.fromEntries(sel.split(',').map((x) => x.split(/==?/))); r = r.filter((o) => match(s, o.metadata?.labels ?? o.labels)); }
  if (name && !r.length) fail(`Error from server (NotFound): ${plural(kind)} "${name}" not found`);
  return r;
}

const splitRef = (args) => (args[0]?.includes('/') ? args.flatMap((a) => a.split('/')).slice(0, 2).concat(args.slice(1)) : args);

function podFor(w, ns, ref) {
  let [kind, name] = ref.includes('/') ? ref.split('/') : ['pod', ref];
  kind = kindOf(kind);
  if (kind === 'Pod') return items(w, 'Pod', ns, name)[0];
  const o = items(w, kind, ns, name)[0];
  const sel = kind === 'Deployment' ? o.spec.selector.matchLabels : kind === 'Job' ? { 'job-name': name } : o.spec.selector;
  return w.k8s.pods.filter((p) => p.ns === ns && match(sel, p.labels)).sort((a, b) => Number(b.ready) - Number(a.ready))[0] ?? fail(`error: no pods found for ${ref}`);
}

function editDeploy(w, ns, ref, fn) {
  const [, name] = ref.includes('/') ? ref.split('/') : [0, ref];
  const d = items(w, 'Deployment', ns, name)[0];
  fn(d.spec.template.spec.containers, d);
  return name;
}

const NO_NAME = 'error: resource(s) were provided, but no name was specified';
const V = 'n namespace o output l selector f filename c container replicas image port target-port type name tail to-revision from-literal from-file limits requests p patch cause timeout local schedule tcp class rule default-backend restart env node-port from for type api-version';
export const k8s = {
  k: (c) => k8s.kubectl(c),
  kubectl({ w, args, stdin }) {
    const k = w.k8s ?? fail('The connection to the server localhost:8080 was refused - did you specify the right host or port?');
    const dd = args.indexOf('--');
    const tail = dd >= 0 ? args.slice(dd + 1) : [];
    const { f, all, _ } = getopt(dd >= 0 ? args.slice(0, dd) : args, V);
    const ns = f.n ?? f.namespace ?? k.ns;
    const [verb, ...r] = _;
    const out = f.o ?? f.output;
    if (!k.namespaces.includes(ns)) { if (verb === 'get') return { err: `No resources found in ${ns} namespace.` }; fail(`Error from server (NotFound): namespaces "${ns}" not found`); }
    const files = () => readFiles(w, all.f ?? all.filename ?? fail('error: must specify one of -f and -k'), stdin, f.validate !== 'false');
    const dry = f['dry-run'] === undefined ? null : f['dry-run'] === 'server' ? 'server' : 'client';
    // Does something with each object. What works is printed, and the mistakes follow at the end.
    const each = (work, none) => {
      const docs = files();
      if (!docs.length) fail(none);
      const said = [];
      const errs = [];
      const notes = [];
      for (const d of docs) {
        if (d.err) { errs.push({ message: d.err }); continue; }
        try { const r = work(d); said.push(r.text); if (r.warn) notes.push(r.warn); for (const x of r.idle ?? []) notes.push(`simulator: ${x} is real, but this site does not act on it.`); } catch (e) { if (!(e instanceof CmdError)) throw e; errs.push(e); }
      }
      const err = [...notes, ...(errs.length > 1 ? errs.map((e) => e.many ?? e.message) : errs.map((e) => e.message))].join('\n');
      return { out: said.length ? `${said.join('\n')}\n` : '', err: err ? `${err}\n` : '', code: errs.length ? 1 : 0 };
    };
    // On the client nothing is checked. With --dry-run=server the server checks, but keeps nothing.
    const put = (d, how) => {
      if (dry === 'client') {
        if (!d.o.metadata?.name) return send(w, d.o, ns, { ...how, file: d.file, loose: true });
        const old = d.o.kind === 'Pod' ? k.pods.some((p) => p.name === d.o.metadata.name && p.ns === ns) : get(k, d.o.kind, d.o.metadata.namespace ?? ns, d.o.metadata.name);
        return { text: out ? make.show(d.o, out, short(d.o.kind)) : `${short(d.o.kind)}/${d.o.metadata.name} ${old && how.declared ? 'configured' : 'created'} (dry run)` };
      }
      const r = send(w, d.o, ns, { ...how, file: d.file, verb: how.verb, loose: f.validate === 'false', dry: !!dry });
      return dry ? { ...r, text: `${r.text} (server dry run)` } : r;
    };
    const create = (o) => {
      if (dry) return (out && make.show(o, out, short(o.kind))) || `${short(o.kind)}/${o.metadata.name} created (${dry === 'server' ? 'server ' : ''}dry run)`;
      const r = applyObj(w, o, ns, { create: true, quick: verb === 'create' && o.kind !== 'Pod' ? `failed to create ${o.kind.toLowerCase()}: ` : '' });
      return (out && make.show(o, out, short(o.kind))) || r;
    };
    const remove = (kind, name, space) => {
      const o = items(w, kind, space, name)[0];
      if (['PersistentVolume', 'StorageClass', 'Node', 'Event', 'Endpoints', 'EndpointSlice', 'ReplicaSet'].includes(kind)) fail(`simulator: deleting a ${kind} is real, but this site does not simulate it.`);
      if (kind === 'Pod') k.pods = k.pods.filter((p) => p !== o);
      else if (kind === 'Namespace') { k.namespaces = k.namespaces.filter((n) => n !== name); for (const id of Object.keys(k.objs)) if (k.objs[id].metadata.namespace === name) delete k.objs[id]; }
      else if (kind === 'Job') dropJob(k, o);
      else if (kind === 'PersistentVolumeClaim') o.term = true;
      else {
        delete k.objs[key(kind, space, name)];
        if (kind === 'Deployment') k.pods = k.pods.filter((p) => !(p.deploy === name && p.ns === space));
        if (kind === 'CronJob') jobsOf(k, o).forEach((j) => dropJob(k, j));
      }
      delete k.applied?.[key(kind, space, name)];
      return DELETED(kind, name, space);
    };
    switch (verb) {
      case undefined: case 'help': return 'Modelled here: get describe logs apply create delete scale rollout set expose exec run edit patch label cordon uncordon drain top port-forward autoscale config explain';
      case 'version': return 'Client Version: v1.36.1 (simulated)\nServer Version: v1.36.1';
      case 'cluster-info': return 'Kubernetes control plane is running at https://drydock-cluster:6443';
      case 'config': if (r[0] === 'use-context' && r[1] !== 'drydock') fail(r[1] ? `error: no context exists with the name: "${r[1]}"` : 'error: context not provided'); if (r[0] === 'use-context') return 'Switched to context "drydock".'; if (!['set-context', 'current-context', 'view'].includes(r[0])) fail(absent(`kubectl config ${r[0]}`)); if (r[0] === 'set-context') { k.ns = ns; return 'Context "drydock" modified.'; } return r[0] === 'current-context' ? 'drydock' : yaml.dump({ 'current-context': 'drydock', namespace: k.ns });
      case 'explain': {
        const [name, ...path] = (r[0] ?? '').split('.');
        const kind = Object.keys(KINDS).find((x) => KINDS[x].includes(name.toLowerCase()));
        if (!kind) { if (Object.keys(OTHER).some((x) => OTHER[x].includes(name.toLowerCase()) || x.toLowerCase() === name.toLowerCase())) notHere(name); fail(`the server doesn't have a resource type "${name}"`); }
        const [g, v] = (API[kind] ?? 'v1').includes('/') ? API[kind].split('/') : ['', 'v1'];
        const x = explain(kind, g, v, path, !!f.recursive);
        if (x.err) fail(x.err);
        return { out: x.out, err: f.recursive ? '' : 'simulator: the real command also prints a description under each field.\n', code: 0 };
      }
      case 'api-resources': return { out: table([['NAME', 'SHORTNAMES', 'APIVERSION', 'NAMESPACED', 'KIND'], ...Object.keys(KINDS).sort((a, b) => (API[a] ?? '').localeCompare(API[b] ?? '') || (KINDS[a][0] < KINDS[b][0] ? -1 : 1)).map((x) => [KINDS[x][0], KINDS[x].slice(1).filter((y) => y !== x.toLowerCase()).join(','), API[x] ?? 'v1', String(!CLUSTERED.has(x)), x])]), err: 'simulator: a real cluster lists more kinds. These are the ones this site simulates.\n', code: 0 };
      case 'wait': {
        const [, name] = splitRef(r);
        const kind = kindOf(splitRef(r)[0]);
        const o = () => items(w, kind, ns, name ?? fail(NO_NAME))[0];
        const want = /^condition=(\w+)$/i.exec(f.for ?? '')?.[1].toLowerCase() ?? fail(f.for ? 'simulator: only --for=condition=... is simulated for kubectl wait.' : 'error: --for must be specified');
        const met = { job: (x) => (want === 'complete' ? x.status.done : want === 'failed' && x.status.dead), pod: (x) => want === 'ready' && x.ready, deployment: (x) => want === 'available' && readyOf(k, x).ready >= x.spec.replicas }[kind.toLowerCase()] ?? notHere(`waiting for a ${kind}`);
        const limit = Math.ceil((/^(\d+)(s|m)?$/.exec(f.timeout ?? '30s') ?? [0, 30]).slice(1).reduce((a, b) => (b === 'm' ? a * 60 : b === 's' || b == null ? Number(a) : Number(b))) / 20);
        for (let i = 0; !met(o()) && i < Math.min(limit, 60); i++) { w.tick++; reconcile(w); }
        return met(o()) ? `${short(kind)}/${name} condition met` : fail(`error: timed out waiting for the condition on ${KINDS[kind][0]}/${name}`);
      }
      case 'get': {
        const ref = splitRef(r);
        if (!ref.length) fail('error: Required resource not specified.');
        const scope = f.A || f['all-namespaces'] ? null : ns;
        const kinds = ref[0] === 'all' ? ['Pod', 'Service', 'Deployment', 'ReplicaSet', 'CronJob', 'Job'] : ref[0].split(',').map(kindOf);
        const parts = [];
        for (const kind of kinds) {
          const names = ref.slice(1);
          const found = names.length ? names.flatMap((n) => items(w, kind, scope, n)) : items(w, kind, scope, null, f.l ?? f.selector);
          if (out && out !== 'wide') {
            const objs = found.map((o) => (kind === 'Pod' ? podObj(o) : clean(o)));
            if (out === 'name') { parts.push(objs.map((o) => `${short(kind)}/${o.metadata.name}`).join('\n')); continue; }
            const root = names.length === 1 ? objs[0] : { apiVersion: 'v1', kind: 'List', items: objs };
            if (out === 'yaml') parts.push(toYaml(root));
            else if (out === 'json') parts.push(`${JSON.stringify(root, null, 4)}\n`);
            else if (/^jsonpath(-as-json|-file)?(=|$)/.test(out)) { if (!out.startsWith('jsonpath=')) fail(out === 'jsonpath' ? 'error: template format specified but no template given' : absent(`kubectl get -o ${out.split('=')[0]}`)); parts.push(jsonpath(out.slice(9), root)); }
            else if (/^(go-)?template=/.test(out)) parts.push(goTemplate(out.slice(out.indexOf('=') + 1), root));
            else if (out === 'go-template' || out === 'template') parts.push(goTemplate(f.template ?? fail('error: template format specified but no template given'), root));
            else if (out.startsWith('custom-columns=')) { const t = columns(out.slice(15), objs); parts.push(table(f['no-headers'] ? t.slice(1) : t)); }
            else fail(`error: unable to match a printer suitable for the output format "${out}"`);
            continue;
          }
          if ((f.w || f.watch) && kinds.length === 1 && rows(w, kind, found, false)) {
            // Prints a line each time something changes, and stops when it has been quiet for a while.
            const shown = new Map();
            const lines = [rows(w, kind, found, out === 'wide')[0]];
            const look = () => { let some = false; const now = names.length ? items(w, kind, scope, null).filter((o) => names.includes(o.metadata?.name ?? o.name)) : items(w, kind, scope, null, f.l ?? f.selector); rows(w, kind, now, out === 'wide').slice(1).forEach((x) => { const what = x.filter((_, i) => !['AGE', 'DURATION'].includes(lines[0][i])).join(); if (shown.get(x[0]) !== what) { shown.set(x[0], what); lines.push(x); some = true; } }); return some; };
            look();
            for (let i = 0, quiet = 0; i < 30 && quiet < 6; i++) { w.pass(1); quiet = look() ? 0 : quiet + 1; }
            return { out: lines.length > 1 ? table(lines) : '', err: 'simulator: nothing changes any more, so the watch ends here. The real one goes on until you press Ctrl+C.', code: 0 };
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
        const ps = sel ? items(w, 'Pod', ns, null, sel) : [podFor(w, ns, r[0] ?? fail("error: expected 'logs [-f] [-p] (POD | TYPE/NAME) [-c CONTAINER]'."))];
        const lines = ps.flatMap((p) => {
          if (p.status === 'Pending' || /Image|Config|Creating/.test(p.status)) fail(`Error from server (BadRequest): container "${p.spec.containers[0].name}" in pod "${p.name}" is waiting to start: ${{ ImagePullBackOff: 'trying and failing to pull image', ErrImagePull: 'image can\'t be pulled' }[p.status] ?? p.status}`);
          if ((f.previous || (f.p && f.p !== undefined)) && !p.restarts) fail(`Error from server (BadRequest): previous terminated container in pod "${p.name}" not found`);
          return p.logs ?? [];
        });
        return lines.slice(-(Number(f.tail) || 500)).join('\n');
      }
      case 'replace': return each((d) => {
        const { kind, metadata: m = {} } = d.o;
        const space = CLUSTERED.has(kind) ? undefined : m.namespace ?? ns;
        const missing = (e) => { const x = new CmdError(e.message.replace('(NotFound): ', `(NotFound): error when replacing "${d.file}": `), 1); x.raw = true; throw x; };
        if (f.force) {
          let said = '';
          if (!dry) try { said = `${remove(kind, m.name, space ?? '')}\n`; } catch (e) { if (!/NotFound/.test(e.message)) throw e; }
          const r = put(d, { create: true });
          return { ...r, text: `${said}${r.text.replace(/ created/, ' replaced')}` };
        }
        try { items(w, kind, space, m.name); } catch (e) { missing(e); }
        if (kind === 'Pod') { const p = k.pods.find((x) => x.name === m.name && x.ns === space); if (p && d.o.spec?.containers?.some((c, i) => JSON.stringify({ ...c, image: 0 }) !== JSON.stringify({ ...p.spec.containers[i], image: 0 }))) fail(`The Pod "${m.name}" is invalid: spec: Forbidden: pod updates may not change fields other than \`spec.containers[*].image\`,\`spec.initContainers[*].image\`,\`spec.activeDeadlineSeconds\`,\`spec.tolerations\` (only additions to existing tolerations),\`spec.terminationGracePeriodSeconds\` (allow it to be set to 1 if it was previously negative)`); }
        (k.applied ??= {})[key(kind, space, m.name)] = true;
        const r = put(d, { declared: true, verb: 'replacing' });
        return { ...r, text: r.text.replace(/ (configured|unchanged|created)( \(|$)/, ' replaced$2') };
      }, 'error: no objects passed to replace');
      case 'apply': return each((d) => put(d, { declared: true }), 'error: no objects passed to apply');
      case 'diff': {
        let text = '';
        for (const d of files()) {
          if (d.err) fail(d.err);
          const o = structuredClone(d.o);
          const space = CLUSTERED.has(o.kind) ? undefined : o.metadata?.namespace ?? ns;
          send(w, o, ns, { file: d.file, declared: true, dry: true });
          const old = o.kind === 'Pod' ? (() => { const p = k.pods.find((x) => x.name === o.metadata.name && x.ns === space); return p && { ...o, metadata: { name: p.name, ...(Object.keys(p.labels).length ? { labels: p.labels } : {}) }, spec: p.spec }; })() : o.kind === 'Namespace' ? (k.namespaces.includes(o.metadata.name) ? o : null) : get(k, o.kind, space, o.metadata.name);
          // The server fills in what the file leaves out, so that is not a difference.
          const next = { ...o, metadata: { ...o.metadata, ...(space ? { namespace: space } : {}) } };
          if (o.kind === 'Deployment') next.spec.replicas ??= old?.spec.replicas ?? 1;
          if (o.kind === 'Service' && old?.spec.type === o.spec.type) o.spec.ports?.forEach((p, n) => { if (old?.spec.ports[n]?.nodePort) p.nodePort ??= old.spec.ports[n].nodePort; });
          if (o.kind === 'PersistentVolumeClaim' && old) { next.spec.storageClassName ??= old.spec.storageClassName; }
          if (o.kind === 'Secret' && next.stringData) { next.data = { ...next.data, ...Object.fromEntries(Object.entries(next.stringData).map(([a, b]) => [a, btoa(b)])) }; delete next.stringData; }
          const show = (x) => { if (!x) return ''; const y = clean(x); delete y.status; if (y.spec) delete y.spec.volumeName; if (y.metadata) y.metadata = { ...y.metadata, ...(space ? { namespace: space } : {}) }; return toYaml(sortKeys(y)); };
          const name = `${(API[o.kind] ?? 'v1').split('/').reverse().length > 1 ? (API[o.kind]).replace('/', '.') : 'v1'}.${o.kind}.${space ?? ''}.${o.metadata.name}`;
          const [a, b] = ['LIVE', 'MERGED'].map((x) => `/tmp/${x}-${parseInt(hash(x + name + w.tick).slice(0, 7), 16)}/${name}`);
          const body = unified(show(old), show(next), a, b);
          const at = `\t${w.now().toISOString().replace('T', ' ').replace('Z', '000000 +0000')}`;
          if (body) text += `diff -u -N ${a} ${b}\n--- ${a}${at}\n+++ ${b}${at}\n${body.slice(body.indexOf('@@'))}`;
        }
        // Like the real one: the exit code is 1 when there is a difference.
        return { out: text, err: '', code: text ? 1 : 0 };
      }
      case 'create': {
        if (f.f || f.filename) return each((d) => put(d, { create: true }), 'error: no objects passed to create');
        let [kd, name] = r;
        if (kd === 'secret' && name === 'generic') name = r[2]; else if (kd === 'secret') fail(absent(`kubectl create secret ${name}`));
        const kind = kindOf(kd);
        const one = (n) => { if (!n) fail(`error: exactly one NAME is required, got 0\nSee 'kubectl create ${kd} -h' for help and examples`); };
        if (kind === 'Service') { one(r[2]); if (name === 'externalname') fail(absent('kubectl create service externalname')); return create(make.service({ clusterip: 'ClusterIP', nodeport: 'NodePort', loadbalancer: 'LoadBalancer' }[name], r[2], all.tcp, f['node-port'])); }
        one(name);
        if (kind === 'Deployment') return create(make.deployment(name, f.image, Number(f.port) || 0, Number(f.replicas ?? 1)));
        if (kind === 'Job') {
          if (f.from) { const [a, b] = f.from.split('/'); if (kindOf(a) !== 'CronJob') { if (kindOf(a) === 'Job') items(w, 'Job', ns, b); fail(`error: from must be an existing cronjob`); } const c = items(w, 'CronJob', ns, b)[0]; const j = { kind: 'Job', apiVersion: 'batch/v1', metadata: { name, annotations: { 'cronjob.kubernetes.io/instantiate': 'manual' } }, spec: structuredClone(c.spec.jobTemplate.spec) }; const text = create(j); const made = get(k, 'Job', ns, name); if (made && !dry) made.owner = b; return text; }
          return create(make.job(name, f.image ?? fail('error: either --image or --from must be specified'), tail));
        }
        if (kind === 'CronJob') return create(make.cronjob(name, f.image, f.schedule, tail, f.restart));
        if (kind === 'Ingress') return create(make.ingress(name, all.rule, { className: f.class, fallback: f['default-backend'] }));
        if (kind === 'Namespace') return create({ kind, apiVersion: 'v1', metadata: { name } });
        if (kind === 'ConfigMap' || kind === 'Secret') {
          const data = {};
          for (const l of all['from-literal'] ?? []) { if (l.indexOf('=') < 1) fail(`error: invalid literal source ${l}, expected key=value`); data[l.slice(0, l.indexOf('='))] = l.slice(l.indexOf('=') + 1); }
          for (const l of all['from-file'] ?? []) { const [a, b] = l.includes('=') ? l.split('=') : [l.split('/').pop(), l]; if (!w.fs.exists(w.path(b))) fail(`error: error reading ${b}: no such file or directory`); data[a] = w.fs.read(w.path(b)); }
          const has = Object.keys(data).length;
          return create({ kind, apiVersion: 'v1', metadata: { name }, ...(has ? { data: kind === 'Secret' ? Object.fromEntries(Object.entries(data).map(([a, b]) => [a, btoa(b)])) : data } : {}) });
        }
        return fail(absent(`kubectl create ${kd}`));
      }
      case 'delete': {
        const drop = remove;
        const missing = (e, file) => { if (!/NotFound/.test(e.message)) throw e; const x = new CmdError(e.message.replace('(NotFound): ', `(NotFound): ${file ? `error when deleting "${file}": ` : ''}`), 1); x.raw = true; if (f['ignore-not-found']) return { text: '' }; throw x; };
        if (f.f || f.filename) return each((d) => { try { return { text: drop(d.o.kind, d.o.metadata?.name, d.o.metadata?.namespace ?? ns) }; } catch (e) { return missing(e, d.file); } }, 'error: no objects passed to delete');
        const pairs = r.some((x) => x.includes('/')) ? r.map((x) => [kindOf(x.split('/')[0]), x.split('/')[1]]) : (() => { const [kd, ...n] = r; const kinds = kd.split(',').map(kindOf); return kinds.flatMap((kind) => (n.length ? n : f.all || f.l || f.selector ? items(w, kind, ns, null, f.l ?? f.selector).map((o) => o.metadata?.name ?? o.name) : fail(NO_NAME)).map((x) => [kind, x])); })();
        const said = [];
        const errs = [];
        for (const [kind, name] of pairs) try { said.push(drop(kind, name, CLUSTERED.has(kind) ? '' : ns)); } catch (e) { if (!(e instanceof CmdError)) throw e; if (!f['ignore-not-found'] || !/NotFound/.test(e.message)) errs.push(e.message); }
        if (!pairs.length) return 'No resources found';
        return { out: said.length ? `${said.join('\n')}\n` : '', err: errs.length ? `${errs.join('\n')}\n` : '', code: errs.length ? 1 : 0 };
      }
      case 'scale': { const [, name] = splitRef(r); const d = items(w, 'Deployment', ns, name ?? fail(NO_NAME))[0]; d.spec.replicas = Number(f.replicas); return `deployment.apps/${d.metadata.name} scaled`; }
      case 'rollout': {
        const [act, ...x] = r;
        const [, name] = splitRef(x);
        const d = items(w, 'Deployment', ns, name ?? fail(NO_NAME))[0];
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
        if (what === 'selector') {
          const [kd, name] = x[0].includes('/') ? x.shift().split('/') : [x.shift(), x.shift()];
          const kind = kindOf(kd);
          if (!x.length) fail('error: selector is required');
          const sel = Object.fromEntries(x.join(',').split(',').map((y) => { if (!/^[^=]+=[^=]*$/.test(y)) fail(`error: invalid label selector: ${y}`); return y.split('='); }));
          const s = items(w, kind, ns, name ?? fail(NO_NAME))[0];
          if (kind !== 'Service') fail(`error: cannot use \`set selector\` on ${KINDS[kind][0]}`);
          if (!dry) s.spec.selector = sel;
          return `service/${name} selector updated${dry ? ` (${dry === 'server' ? 'server ' : ''}dry run)` : ''}`;
        }
        if (!x[0]?.includes('/') && x.length < 2) fail(NO_NAME);
        const ref = x[0].includes('/') ? x.shift() : `${x.shift()}/${x.shift()}`;
        if (!x.length && what !== 'resources') fail(what === 'image' ? 'error: at least one image update is required' : 'error: at least one environment variable must be provided');
        if (what === 'resources' && !f.limits && !f.requests) fail('error: you must specify an update to requests or limits (in the form of --requests/--limits)');
        const name = editDeploy(w, ns, ref, (cs) => {
          if (what === 'image') for (const kv of x) { const [c, img] = [kv.slice(0, kv.indexOf('=')), kv.slice(kv.indexOf('=') + 1)]; const hit = cs.filter((y) => c === '*' || y.name === c); if (!hit.length) fail(`error: unable to find container named "${c}"`); hit.forEach((y) => { y.image = img; }); }
          else if (what === 'env') for (const kv of x) { cs[0].env = (cs[0].env ?? []).filter((e) => e.name !== kv.replace(/-$/, '').split('=')[0]); if (kv.includes('=')) cs[0].env.push({ name: kv.slice(0, kv.indexOf('=')), value: kv.slice(kv.indexOf('=') + 1) }); }
          else if (what === 'resources') { const p = (s) => Object.fromEntries(s.split(',').map((y) => y.split('='))); const res = structuredClone(cs[0].resources ?? {}); if (f.limits) res.limits = { ...res.limits, ...p(f.limits) }; if (f.requests) res.requests = { ...res.requests, ...p(f.requests) }; if (res.requests?.memory && res.limits?.memory && memMi(res.requests.memory) > memMi(res.limits.memory)) fail('The Deployment is invalid: resources.requests: must be less than or equal to memory limit'); cs[0].resources = res; }
          else fail(absent(`kubectl set ${what}`));
        });
        return `deployment.apps/${name} ${what === 'env' ? 'env' : what === 'image' ? 'image' : 'resource requirements'} updated`;
      }
      case 'expose': { const [, name] = splitRef(r); const d = items(w, 'Deployment', ns, name ?? fail(NO_NAME))[0]; const port = Number(f.port ?? d.spec.template.spec.containers[0].ports?.[0]?.containerPort) || fail('error: couldn\'t find port via --port flag or introspection'); const p = { port, protocol: 'TCP', targetPort: Number(f['target-port']) || port }; if (f.type === 'NodePort') p.nodePort = 30000 + (port % 2768); return create({ kind: 'Service', apiVersion: 'v1', metadata: { name: f.name ?? name, ...(d.metadata.labels ? { labels: d.metadata.labels } : {}) }, spec: { ...(f.type ? { type: f.type } : {}), selector: d.spec.selector.matchLabels, ports: [p] } }); }
      case 'exec': {
        const cmd = tail.length ? tail : r.slice(1);
        const p = podFor(w, ns, r[0]);
        if (!/Running/.test(p.status)) fail(`error: Internal error occurred: unable to upgrade connection: container not found ("${p.spec.containers[0].name}")`);
        return podExec(w, p, cmd, ['kubectl', 'exec', '-n', ns, p.name, '--']);
      }
      case 'run': {
        const name = r[0];
        const given = all.l ?? all.labels;
        const labels = given ? Object.fromEntries(given.flatMap((x) => String(x).split(',')).map((x) => x.split('='))) : null;
        const cmd = tail.length ? tail : r.slice(1);
        const env = (all.env ?? []).map((x) => ({ name: x.split('=')[0], value: x.slice(x.indexOf('=') + 1) }));
        const asks = f.i || f.t || f.stdin || f.tty;
        // Without a command, these images start a shell.
        const does = cmd.length ? cmd : asks && /^(busybox|alpine|ubuntu|debian)(:|$)/.test(f.image) ? ['sh'] : [];
        if ((asks || f.rm) && does.length && !dry) {
          if (k.pods.some((p) => p.name === name && p.ns === ns)) fail(`Error from server (AlreadyExists): pods "${name}" already exists`);
          // The files that a shell in this Pod makes stay until you leave it.
          const p = w.inside?.pod ?? { ns, name, env: Object.fromEntries(env.map((x) => [x.name, x.value])), labels: labels ?? { run: name }, spec: { containers: [{ name, image: f.image }] } };
          if (w.inside) w.inside.pod = p;
          const say = podExec(w, p, /^curlimages\/curl/.test(f.image) && !/^(curl|sh|\/bin\/sh)$/.test(does[0]) ? ['curl', ...does] : does, ['kubectl', 'run', ...(dd >= 0 ? args.slice(0, dd) : args).filter((a) => a !== 'run'), '--']);
          if (w.nest && f.rm) w.nest.bye = `${DELETED('Pod', name, ns)}\n`;
          return say;
        }
        if (f.restart && !['Always', 'OnFailure', 'Never'].includes(f.restart)) fail(`error: invalid restart policy: ${f.restart}`);
        return create(make.pod(name, f.image, { labels, env, port: Number(f.port) || 0, restart: f.restart, [f.command ? 'command' : 'args']: cmd }));
      }
      case 'edit': { const [kd, name] = splitRef(r); const o = items(w, kindOf(kd), ns, name)[0]; const p = `/tmp/kubectl-edit-${name}.yaml`; w.fs.nodes[p] = { t: 'f', m: 0o600, o: w.user, c: toYaml(clean(o)).replace(/^status:[\s\S]*/m, '') }; (k.applied ??= {})[key(kindOf(kd), ns, name)] = true; w.edit = { path: p, after: `kubectl apply -f ${p}` }; return `Opening ${kd}/${name}. Saving applies it to the cluster.`; }
      case 'patch': { const [kd, name] = splitRef(r); const o = items(w, kindOf(kd), ns, name)[0]; const text = f.p ?? f.patch ?? (f['patch-file'] ? w.fs.read(w.path(f['patch-file'])) : fail('error: must specify --patch or --patch-file containing the contents of the patch')); const type = f.type ?? 'strategic'; if (!['json', 'merge', 'strategic'].includes(type)) fail(`error: --type must be one of [json merge strategic], not "${type}"`); const n = structuredClone(o); if (type === 'json') jsonPatch(n, text, `${short(o.kind)}/${name}`); else mergePatch(n, loadYaml(text)[0], type === 'merge'); if (JSON.stringify(n) === JSON.stringify(o)) return `${short(o.kind)}/${name} patched (no change)`; delete n.status; delete n.pv; delete n.term; delete n.owner; (k.applied ??= {})[key(o.kind, ns, name)] = true; applyObj(w, n, ns, { declared: true, file: 'patch' }); return `${short(o.kind)}/${name} patched`; }
      case 'label': { const [kd, name, ...kv] = splitRef(r); const kind = kindOf(kd); const o = kind === 'Node' ? k.nodes.find((n) => n.name === name) : items(w, kind, ns, name)[0]; const l = kind === 'Pod' || kind === 'Node' ? o.labels : (o.metadata.labels ??= {}); for (const x of kv) { if (x.endsWith('-')) { delete l[x.slice(0, -1)]; continue; } const [a, b] = x.split('='); if (a in l && l[a] !== b && !f.overwrite) fail(`error: '${a}' already has a value (${l[a]}), and --overwrite is false`); l[a] = b; } return `${short(kind)}/${name} labeled`; }
      case 'cordon': case 'uncordon': case 'drain': {
        const n = k.nodes.find((x) => x.name === r[0].replace('node/', '')) ?? fail(`Error from server (NotFound): nodes "${r[0]}" not found`);
        n.cordoned = verb !== 'uncordon';
        if (verb === 'drain') k.pods = k.pods.filter((p) => p.node !== n.name);
        return `node/${n.name} ${verb === 'uncordon' ? 'uncordoned' : verb === 'drain' ? 'drained' : 'cordoned'}`;
      }
      case 'taint': { const n = k.nodes.find((x) => x.name === r[1]) ?? fail(`Error from server (NotFound): nodes "${r[1]}" not found`); if (r[2].endsWith('-')) delete n.taint; else { const m = /^([^=:]+)=?([^:]*):/.exec(r[2]) ?? fail(`error: invalid taint spec: ${r[2]}`); n.taint = { key: m[1], value: m[2] }; } return `node/${n.name} modified`; }
      case 'top': { if (kindOf(r[0]) === 'Node') return table([['NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...k.nodes.map((n) => [n.name, `${Math.round(usage(k, n.name).cpu * 0.6 + 80)}m`, `${Math.round(usage(k, n.name).mem * 0.7 + 420)}Mi`])]); return table([['NAME', 'CPU(cores)', 'MEMORY(bytes)'], ...k.pods.filter((p) => p.ns === ns && p.status === 'Running').map((p) => [p.name, '12m', `${w.apps[p.spec.containers[0].image]?.mem ?? 24}Mi`])]); }
      case 'port-forward': { const [kd, name] = r[0].includes('/') ? r[0].split('/') : ['pod', r[0]]; let kind = kindOf(kd); let nm = name; if (kind === 'Deployment') { kind = 'Pod'; nm = podFor(w, ns, r[0]).name; } else items(w, kind, ns, name); const [a, b] = (r[1] ?? fail('error: TYPE/NAME and list of ports are required')).split(':').map(Number); k.forwards = k.forwards.filter((x) => x.local !== a); k.forwards.push({ local: a, remote: b ?? a, kind, name: nm, ns }); return `Forwarding from 127.0.0.1:${a} -> ${b ?? a}\nsimulator: this keeps running. The real command keeps your terminal busy until you press Ctrl+C.`; }
      default: return fail(absent(`kubectl ${verb}`));
    }
  },
};

function podExec(w, p, cmd, nestArgv) {
  if (/^(\/bin\/)?(sh|bash)$/.test(cmd[0] ?? '') && cmd.length === 1) {
    w.nest = { argv: nestArgv, label: p.name };
    return `You are now inside ${p.name}. Type exit to leave.`;
  }
  const r = inside(w, p, p.env, (child) => child.runArgv(cmd.map((c, i) => (i ? c : c.replace(/^\/bin\//, '')))));
  if (r.code) r.err += `command terminated with exit code ${r.code}\n`;
  return r;
}

// kubectl patch --type=json: a list of changes, each with a path such as /spec/replicas.
function jsonPatch(o, text, name) {
  let ops;
  try { ops = JSON.parse(text); } catch { try { ops = yaml.load(text); } catch { ops = null; } }
  if (!Array.isArray(ops)) fail(`error: unable to parse ${JSON.stringify(text)}: json: cannot unmarshal object into Go value of type jsonpatch.Patch`);
  const no = () => fail('The request is invalid: the server rejected our request due to an error in our request');
  for (const { op, path, value } of ops) {
    const keys = String(path ?? '').split('/').slice(1).map((x) => x.replaceAll('~1', '/').replaceAll('~0', '~'));
    const last = keys.pop() ?? no();
    const at = keys.reduce((x, k) => (x && typeof x === 'object' && Object.hasOwn(x, k) ? x[k] : no()), o);
    if (!at || typeof at !== 'object') no();
    const there = Object.hasOwn(at, last);
    if (op === 'add') { if (!Array.isArray(at)) at[last] = value; else if (last === '-') at.push(value); else if (Number(last) <= at.length) at.splice(Number(last), 0, value); else no(); }
    else if (op === 'replace') { if (!there) no(); at[last] = value; }
    else if (op === 'remove') { if (!there) no(); if (Array.isArray(at)) at.splice(Number(last), 1); else delete at[last]; }
    else if (op === 'test') { if (JSON.stringify(at[last]) !== JSON.stringify(value)) no(); }
    else if (op === 'move' || op === 'copy') fail(`simulator: "${op}" in a JSON patch is real, but this site does not simulate it.`);
    else no();
  }
}
function mergePatch(o, p, whole) {
  for (const [a, b] of Object.entries(p)) {
    if (b === null) delete o[a];
    else if (!whole && Array.isArray(b) && Array.isArray(o[a]) && b.every((x) => x?.name)) for (const x of b) { const t = o[a].find((y) => y.name === x.name); if (t) mergePatch(t, x); else o[a].push(x); }
    else if (b && typeof b === 'object' && !Array.isArray(b) && o[a] && typeof o[a] === 'object') mergePatch(o[a], b, whole);
    else o[a] = b;
  }
}

