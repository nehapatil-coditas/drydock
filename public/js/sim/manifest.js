// Reads Kubernetes files: YAML errors as kubectl words them, and the checks that the API server makes.
// YAML messages and everything kubectl says by itself are compared with recordings of the real kubectl.
// What only a real API server says (unknown fields, wrong values) follows its source code from memory.
import * as yaml from '../../vendor/js-yaml.mjs';

// ---- YAML -------------------------------------------------------------------------------------

const KEY = /^("[^"]*"|'[^']*'|[^\s#'"[\]{},&*!|>%@`-][^#]*?|-[^\s#][^#]*?)\s*:(\s+(.*))?$/;

// Finds the first mistake the way the real parser meets it. n counts from 1.
function yamlFault(text) {
  const rows = text.replace(/\n$/, '').split('\n');
  const levels = [];
  const at = (n, m) => (n > 1 || !m.startsWith('mapping') ? `line ${n}: ${m}` : m);
  let open = null; // a plain text that may go on in the next line. at: the column it has to be deeper than
  let block = -1; // inside a | or > text, which must be deeper than this
  let want = null; // a word at the place of a key, without its colon
  for (let i = 0; i < rows.length; i++) {
    const raw = rows[i];
    const n = i + 1;
    if (!raw.trim() || (/^\s*#/.test(raw) && !open)) continue;
    let col = /^ */.exec(raw)[0].length;
    if (block >= 0) { if (col > block) continue; block = -1; }
    if (want) return at(n, "could not find expected ':'");
    let s = raw.slice(col).replace(/\s+#.*$/, '').trimEnd();
    if (s[0] === '\t') return at(n, open ? 'found a tab character that violates indentation' : 'found character that cannot start any token');
    if (open && col > open.at) {
      if (KEY.test(s.replace(/^(- +)+/, ''))) return at(n, 'mapping values are not allowed in this context');
      continue;
    }
    open = null;
    while (levels.length && levels.at(-1).col > col) levels.pop();
    let top = levels.at(-1);
    const dash = /^-(\s|$)/.test(s);
    if (top && top.col === col && top.type === 'seq' && !dash) { if (top.loose) { levels.pop(); top = levels.at(-1); } else return at(n - 1, "did not find expected '-' indicator"); }
    if (top && top.col < col && !top.wait) return at(n - 1, top.type === 'seq' && !top.loose ? "did not find expected '-' indicator" : 'did not find expected key');
    if (top && top.col === col && top.type === 'map' && dash) { if (!top.wait) return at(n - 1, 'did not find expected key'); levels.push({ type: 'seq', col, loose: true }); }
    while (/^-(\s|$)/.test(s)) {
      if (levels.at(-1)?.type !== 'seq' || levels.at(-1).col < col) { if (levels.length) levels.at(-1).wait = false; levels.push({ type: 'seq', col }); }
      levels.at(-1).wait = false;
      const rest = s.slice(1).trimStart();
      if (!rest) { levels.at(-1).wait = true; s = ''; break; }
      col += s.length - rest.length;
      s = rest;
    }
    if (!s) continue;
    const key = KEY.exec(s);
    let v = s;
    if (key) {
      if (levels.at(-1)?.type !== 'map' || levels.at(-1).col < col) { if (levels.length) levels.at(-1).wait = false; levels.push({ type: 'map', col, fresh: true }); }
      top = levels.at(-1);
      top.wait = !key[3];
      v = key[3] ?? '';
      if (!v) continue;
      if (!/^["'[{|>]/.test(v) && /:(\s|$)/.test(v)) return at(n, 'mapping values are not allowed in this context');
    } else if (levels.at(-1)?.type === 'map' && levels.at(-1).col === col) { want = s; continue; }
    if (/^[%@`]/.test(v)) return at(n, 'found character that cannot start any token');
    if (/^\*/.test(v)) return `unknown anchor '${v.slice(1)}' referenced`;
    if (/^[|>][-+\d]*$/.test(v)) { block = levels.at(-1)?.col ?? 0; continue; }
    if (/^["']/.test(v)) {
      const end = v[0] === '"' ? /^"(?:[^"\\]|\\.)*"/.exec(v) : /^'(?:[^']|'')*'/.exec(v);
      if (!end) { const more = rows.slice(i + 1).findIndex((x) => x.includes(v[0])); if (more < 0) return at(rows.length + 1, 'found unexpected end of stream'); return at(n + more, 'did not find expected key'); }
      if (end[0].length < v.length) return /^\s*:(\s|$)/.test(v.slice(end[0].length)) ? at(n, 'mapping values are not allowed in this context') : at(n - 1, 'did not find expected key');
      continue;
    }
    if (/^[[{]/.test(v)) {
      const close = v[0] === '[' ? ']' : '}';
      const bare = v.replace(/"[^"]*"|'[^']*'/g, 'q');
      if (!bare.includes(close)) return at(n, `did not find expected ',' or '${close}'`);
      if (/q\s+q/.test(bare)) return at(n - 1, `did not find expected ',' or '${close}'`);
      continue;
    }
    open = { at: levels.at(-1)?.col ?? -1 };
    if (!key && levels.at(-1)?.type === 'map' && levels.at(-1).col < col) levels.at(-1).wait = false;
  }
  return want ? at(rows.length + 1, "could not find expected ':'") : null;
}

// Each document of a file by itself, as kubectl reads them: [{ o }, { err }]. After a mistake in the YAML the rest is not read.
export function parseDocs(text) {
  const out = [];
  for (let part of text.replaceAll('\r', '').split(/^---(?:[ \t].*)?(?:\n|$)/m)) {
    if (!part.replace(/^\s*#.*$/gm, '').trim()) continue;
    // When the first line is indented, the document ends where a line is not. kubectl ignores the rest.
    const lead = /^( +)[^\s#]/.exec(part)?.[1].length;
    if (lead) { const l = part.split('\n'); const end = l.findIndex((x) => x.trim() && /^ */.exec(x)[0].length < lead); if (end > 0) part = l.slice(0, end).join('\n'); }
    let o;
    try { o = yaml.load(part, { json: true }); } catch (e) {
      out.push({ yaml: `error converting YAML to JSON: yaml: ${yamlFault(part) ?? `line ${(e.mark?.line ?? 0) + 1}: did not find expected key`}` });
      break;
    }
    if (o?.kind === 'List' && Array.isArray(o.items)) out.push(...o.items.map((x) => ({ o: x })));
    else out.push({ o });
  }
  return out;
}

// Prints YAML like kubectl: keys in order, lists without extra spaces, double quotes around text that looks like a number.
export const toYaml = (o) => yaml.dump(o, { sortKeys: true, noArrayIndent: true, lineWidth: -1, noRefs: true }).replace(/'([^'\n]*)'$/gm, (m, s) => { try { return typeof yaml.load(s) === 'string' && s ? m : `"${s}"`; } catch { return m; } });

// ---- the fields -------------------------------------------------------------------------------

// Each type: field:type. Types: s text, i number, b yes or no, is number or text, q quantity, {s} map of texts, bytes,
// [X] list. A * in front: real, but this site does not act on it. A ! behind: required.
const F = {
  Meta: 'name:s namespace:s labels:{s} annotations:{s} generateName:s *finalizers:any *ownerReferences:any *uid:any *resourceVersion:any *generation:any *creationTimestamp:any *deletionTimestamp:any *deletionGracePeriodSeconds:any *managedFields:any *selfLink:any',
  Pod: 'spec:PodSpec status:any',
  PodSpec: 'containers:[Container]! volumes:[Volume] restartPolicy:s nodeSelector:{s} tolerations:[Toleration] nodeName:s *initContainers:[Container] *ephemeralContainers:any *serviceAccountName:s *serviceAccount:s *automountServiceAccountToken:b *terminationGracePeriodSeconds:i *activeDeadlineSeconds:i *dnsPolicy:s *dnsConfig:any *hostNetwork:b *hostPID:b *hostIPC:b *hostUsers:b *shareProcessNamespace:b *securityContext:any *imagePullSecrets:any *hostname:s *hostnameOverride:s *subdomain:s *affinity:any *schedulerName:s *hostAliases:any *priorityClassName:s *priority:i *readinessGates:any *runtimeClassName:s *enableServiceLinks:b *preemptionPolicy:s *overhead:any *topologySpreadConstraints:any *setHostnameAsFQDN:b *os:any *schedulingGates:any *resourceClaims:any *resources:any *workloadRef:any',
  Container: 'name:s! image:s command:[s] args:[s] workingDir:s ports:[ContainerPort] envFrom:[EnvFromSource] env:[EnvVar] resources:ResourceRequirements volumeMounts:[VolumeMount] livenessProbe:Probe readinessProbe:Probe startupProbe:Probe imagePullPolicy:s *volumeDevices:any *resizePolicy:any *restartPolicy:s *restartPolicyRules:any *lifecycle:any *terminationMessagePath:s *terminationMessagePolicy:s *securityContext:any *stdin:b *stdinOnce:b *tty:b',
  ContainerPort: 'containerPort:i! name:s protocol:s *hostPort:i *hostIP:s',
  EnvFromSource: 'configMapRef:Ref secretRef:Ref *prefix:s',
  Ref: 'name:s *optional:b',
  EnvVar: 'name:s! value:s valueFrom:EnvVarSource',
  EnvVarSource: 'configMapKeyRef:KeyRef secretKeyRef:KeyRef *fieldRef:any *resourceFieldRef:any *fileKeyRef:any',
  KeyRef: 'name:s key:s! *optional:b',
  ResourceRequirements: 'limits:{q} requests:{q} *claims:any',
  VolumeMount: 'name:s! mountPath:s! *readOnly:b *subPath:s *subPathExpr:s *mountPropagation:s *recursiveReadOnly:s',
  Volume: 'name:s! configMap:CmVolume secret:SecretVolume emptyDir:EmptyDir persistentVolumeClaim:PvcVolume *hostPath:any *nfs:any *projected:any *csi:any *downwardAPI:any *ephemeral:any *image:any',
  CmVolume: 'name:s *items:any *defaultMode:i *optional:b',
  SecretVolume: 'secretName:s *items:any *defaultMode:i *optional:b',
  EmptyDir: '*medium:s *sizeLimit:q',
  PvcVolume: 'claimName:s! *readOnly:b',
  Probe: 'httpGet:HTTPGetAction tcpSocket:TCPSocketAction *exec:any *grpc:any initialDelaySeconds:i periodSeconds:i failureThreshold:i *timeoutSeconds:i *successThreshold:i *terminationGracePeriodSeconds:i',
  HTTPGetAction: 'path:s port:is! *host:s *scheme:s *httpHeaders:any',
  TCPSocketAction: 'port:is! *host:s',
  Toleration: 'key:s operator:s value:s effect:s *tolerationSeconds:i',
  Deployment: 'spec:DeploymentSpec status:any',
  DeploymentSpec: 'replicas:i selector:LabelSelector! template:PodTemplateSpec! strategy:DeploymentStrategy paused:b *minReadySeconds:i *revisionHistoryLimit:i *progressDeadlineSeconds:i',
  LabelSelector: 'matchLabels:{s} matchExpressions:[LabelSelectorRequirement]',
  LabelSelectorRequirement: 'key:s! operator:s! values:[s]',
  PodTemplateSpec: 'metadata:Meta spec:PodSpec',
  DeploymentStrategy: 'type:s rollingUpdate:RollingUpdateDeployment',
  RollingUpdateDeployment: 'maxSurge:is maxUnavailable:is',
  ReplicaSet: 'spec:any status:any',
  Service: 'spec:ServiceSpec status:any',
  ServiceSpec: 'selector:{s} ports:[ServicePort] type:s clusterIP:s *clusterIPs:any *externalName:s *externalIPs:any *sessionAffinity:s *sessionAffinityConfig:any *loadBalancerIP:s *loadBalancerClass:s *loadBalancerSourceRanges:any *externalTrafficPolicy:s *internalTrafficPolicy:s *healthCheckNodePort:i *publishNotReadyAddresses:b *ipFamilies:any *ipFamilyPolicy:s *allocateLoadBalancerNodePorts:b *trafficDistribution:s',
  ServicePort: 'name:s port:i! targetPort:is nodePort:i protocol:s *appProtocol:s',
  ConfigMap: 'data:{s} *binaryData:any *immutable:b',
  Secret: 'data:{bytes} stringData:{s} type:s *immutable:b',
  Namespace: 'spec:any status:any',
  PersistentVolumeClaim: 'spec:PersistentVolumeClaimSpec status:any',
  PersistentVolumeClaimSpec: 'accessModes:[s] resources:VolumeResourceRequirements storageClassName:s *volumeMode:s *volumeName:s *selector:any *dataSource:any *dataSourceRef:any *volumeAttributesClassName:s',
  VolumeResourceRequirements: 'requests:{q} limits:{q}',
  Ingress: 'spec:IngressSpec status:any',
  IngressSpec: 'rules:[IngressRule] ingressClassName:s defaultBackend:IngressBackend *tls:any',
  IngressRule: 'host:s http:HTTPIngressRuleValue',
  HTTPIngressRuleValue: 'paths:[HTTPIngressPath]!',
  HTTPIngressPath: 'path:s pathType:s! backend:IngressBackend!',
  IngressBackend: 'service:IngressServiceBackend *resource:any',
  IngressServiceBackend: 'name:s! port:ServiceBackendPort',
  ServiceBackendPort: 'number:i name:s',
  NetworkPolicy: 'spec:NetworkPolicySpec status:any',
  NetworkPolicySpec: 'podSelector:LabelSelector ingress:[NetworkPolicyIngressRule] policyTypes:[s] *egress:any',
  NetworkPolicyIngressRule: 'from:[NetworkPolicyPeer] ports:[NetworkPolicyPort]',
  NetworkPolicyPort: 'port:is protocol:s endPort:i',
  NetworkPolicyPeer: 'podSelector:LabelSelector *namespaceSelector:any *ipBlock:any',
  Job: 'spec:JobSpec status:any',
  JobSpec: 'template:PodTemplateSpec! backoffLimit:i completions:i parallelism:i *activeDeadlineSeconds:i *ttlSecondsAfterFinished:i *suspend:b *completionMode:s *selector:any *manualSelector:b *podFailurePolicy:any *successPolicy:any *backoffLimitPerIndex:i *maxFailedIndexes:i *podReplacementPolicy:s *managedBy:s',
  CronJob: 'spec:CronJobSpec status:any',
  CronJobSpec: 'schedule:s! jobTemplate:JobTemplateSpec! suspend:b successfulJobsHistoryLimit:i failedJobsHistoryLimit:i *concurrencyPolicy:s *startingDeadlineSeconds:i *timeZone:s',
  JobTemplateSpec: 'metadata:Meta spec:JobSpec',
  Event: 'type:any', Node: 'spec:any status:any', Endpoints: 'subsets:any', StorageClass: 'provisioner:s!', PersistentVolume: 'spec:any status:any',
};
const FIELDS = Object.fromEntries(Object.entries(F).map(([k, v]) => [k, Object.fromEntries(v.split(' ').map((x) => { const [, star, name, type, need] = /^(\*?)(\w+):(.+?)(!?)$/.exec(x); return [name, { type, need: !!need, idle: !!star }]; }))]));
const GO = { Meta: 'ObjectMeta', Ref: 'LocalObjectReference', KeyRef: 'KeySelector', CmVolume: 'ConfigMapVolumeSource', SecretVolume: 'SecretVolumeSource', EmptyDir: 'EmptyDirVolumeSource', PvcVolume: 'PersistentVolumeClaimVolumeSource' };
const goName = (t) => GO[t] ?? t;
const NAMES = { s: 'string', i: 'integer', b: 'boolean', is: 'IntOrString', q: 'Quantity', '{s}': 'map[string]string', '{q}': 'map[string]Quantity', '{bytes}': 'map[string]string', any: 'Object' };
const typeName = (t) => (t[0] === '[' ? `[]${typeName(t.slice(1, -1))}` : NAMES[t] ?? goName(t));
const top = (kind) => ({ apiVersion: { type: 's' }, kind: { type: 's' }, metadata: { type: 'Meta' }, ...FIELDS[kind] });

// Can this object be read at all? Gives { bad } with the words of the API server, and { idle }: fields without effect here.
export function decode(o) {
  const unknown = [];
  const idle = [];
  let wrong = null;
  const kindOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : { object: 'object', string: 'string', number: 'number', boolean: 'bool' }[typeof v]);
  const mis = (v, go, plain, owner) => { wrong ??= `json: cannot unmarshal ${kindOf(v)} into Go struct field ${owner}.${plain} of type ${go}`; };
  const quantity = (v) => { const s = String(v); if (!/^[+-]?[0-9.]+[eEinumkKMGTP]*[-+]?[0-9]*$/.test(s)) wrong ??= "quantities must match the regular expression '^([+-]?[0-9.]+)([eEinumkKMGTP]*[-+]?[0-9]*)$'"; else if (!/^[+-]?[0-9.]+([numkMGTPE]|[KMGTPE]i|[eE][-+]?\d+)?$/.test(s)) wrong ??= "unable to parse quantity's suffix"; };
  const one = (v, type, path, plain, owner) => {
    if (v === null || v === undefined || type === 'any') return;
    if (type[0] === '[') { if (!Array.isArray(v)) return mis(v, `[]${type[1] === 's' && type.length === 3 ? 'string' : `v1.${goName(type.slice(1, -1))}`}`, plain, owner); v.forEach((x, i) => one(x, type.slice(1, -1), `${path}[${i}]`, plain, owner)); return; }
    if (type[0] === '{') {
      if (typeof v !== 'object' || Array.isArray(v)) return mis(v, type === '{q}' ? 'v1.ResourceList' : `map[string]${type === '{bytes}' ? '[]uint8' : 'string'}`, plain, owner);
      for (const x of Object.values(v)) { if (type === '{q}') { quantity(x); continue; } if (x === null) continue; if (typeof x !== 'string') mis(x, type === '{bytes}' ? '[]uint8' : 'string', plain, owner); else if (type === '{bytes}' && !/^[A-Za-z0-9+/\s]*={0,2}$/.test(x)) wrong ??= `illegal base64 data at input byte ${x.search(/[^A-Za-z0-9+/]/)}`; else if (type === '{bytes}' && x.replace(/\s/g, '').length % 4) wrong ??= `illegal base64 data at input byte ${Math.floor(x.length / 4) * 4}`; }
      return;
    }
    if (type === 's') { if (typeof v !== 'string') mis(v, 'string', plain, owner); return; }
    if (type === 'b') { if (typeof v !== 'boolean') mis(v, 'bool', plain, owner); return; }
    if (type === 'i') { if (typeof v !== 'number') mis(v, 'int32', plain, owner); else if (!Number.isInteger(v)) wrong ??= `json: cannot unmarshal number ${v} into Go struct field ${owner}.${plain} of type int32`; return; }
    if (type === 'is') { if (!['string', 'number'].includes(typeof v)) mis(v, 'intstr.IntOrString', plain, owner); return; }
    if (type === 'q') { quantity(v); return; }
    if (typeof v !== 'object' || Array.isArray(v)) return mis(v, `v1.${goName(type)}`, plain, owner);
    walk(v, FIELDS[type], path, plain, goName(type));
  };
  const walk = (v, fields, path, plain, owner) => {
    for (const [k, x] of Object.entries(v)) {
      const f = Object.hasOwn(fields, k) ? fields[k] : null;
      const p = path ? `${path}.${k}` : k;
      if (!f) { unknown.push(`unknown field "${p}"`); continue; }
      if (f.idle && x !== null) idle.push(p);
      one(x, f.type, p, plain ? `${plain}.${k}` : k, owner);
    }
  };
  walk(o, top(o.kind), '', '', o.kind);
  const bad = wrong ?? (unknown.length ? `strict decoding error: ${unknown.join(', ')}` : null);
  return { bad: bad && `${o.kind} in version "${o.apiVersion.split('/').pop()}" cannot be handled as a ${o.kind}: ${bad}`, idle: idle.filter((x) => !x.startsWith('metadata.')) };
}

// ---- explain ----------------------------------------------------------------------------------

export function explain(kind, group, version, path, deep) {
  let fields = top(kind);
  let type = kind;
  let list = false;
  for (const p of path) {
    const f = Object.hasOwn(fields ?? {}, p) ? fields[p] : null;
    if (!f) return { err: `error: field "${p}" does not exist` };
    list = f.type[0] === '[';
    type = f.type.replace(/^\[(.*)\]$/, '$1');
    fields = FIELDS[type];
  }
  const shown = `${list ? '[]' : ''}${typeName(type)}`;
  const print = (fs, n, trail = []) => Object.entries(fs).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, f]) => { const t = f.type.replace(/^\[(.*)\]$/, '$1'); return `${' '.repeat(n)}${k}\t<${typeName(f.type)}>${f.need ? ' -required-' : ''}\n${deep && FIELDS[t] && !trail.includes(t) ? print(FIELDS[t], n + 2, [...trail, t]) : ''}`; }).join('');
  const head = `${group ? `GROUP:      ${group}\n` : ''}KIND:       ${kind}\nVERSION:    ${version}\n`;
  if (!path.length) return { out: `${head}\nFIELDS:\n${print(fields, 2)}` };
  return { out: `${head}\nFIELD: ${path.at(-1)} <${shown}>\n${fields ? `\nFIELDS:\n${print(fields, 2)}` : ''}` };
}

// ---- the values -------------------------------------------------------------------------------

const SUB = "a lowercase RFC 1123 subdomain must consist of lower case alphanumeric characters, '-' or '.', and must start and end with an alphanumeric character (e.g. 'example.com', regex used for validation is '[a-z0-9]([-a-z0-9]*[a-z0-9])?(\\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*')";
const LABEL = "a lowercase RFC 1123 label must consist of lower case alphanumeric characters or '-', and must start and end with an alphanumeric character (e.g. 'my-name',  or '123-abc', regex used for validation is '[a-z0-9]([-a-z0-9]*[a-z0-9])?')";
const L1035 = "a DNS-1035 label must consist of lower case alphanumeric characters or '-', start with an alphabetic character, and end with an alphanumeric character (e.g. 'my-name',  or 'abc-123', regex used for validation is '[a-z]([-a-z0-9]*[a-z0-9])?')";
const VALUE = "a valid label must be an empty string or consist of alphanumeric characters, '-', '_' or '.', and must start and end with an alphanumeric character (e.g. 'MyValue',  or 'my_value',  or '12345', regex used for validation is '(([A-Za-z0-9][-A-Za-z0-9_.]*)?[A-Za-z0-9])?')";
const ENV = "a valid environment variable name must consist only of printable ASCII characters other than '='";
const is = { sub: (s) => /^[a-z0-9]([-a-z0-9]*[a-z0-9])?(\.[a-z0-9]([-a-z0-9]*[a-z0-9])?)*$/.test(s), label: (s) => /^[a-z0-9]([-a-z0-9]*[a-z0-9])?$/.test(s) && s.length < 64, l1035: (s) => /^[a-z]([-a-z0-9]*[a-z0-9])?$/.test(s) && s.length < 64 };
const J = JSON.stringify;
const sorted = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : Array.isArray(v) ? v.map(sorted) : v);
export const sameValue = (a, b) => J(sorted(a)) === J(sorted(b));
const matches = (sel, labels) => Object.entries(sel).every(([a, b]) => labels?.[a] === b);
const UNITS = { m: 1e-3, k: 1e3, M: 1e6, G: 1e9, T: 1e12, Ki: 2 ** 10, Mi: 2 ** 20, Gi: 2 ** 30, Ti: 2 ** 40 };
export const amount = (q) => { const m = /^([+-]?[0-9.]+)([A-Za-z]*)$/.exec(String(q)); return m ? Number(m[1]) * (UNITS[m[2]] ?? 1) : NaN; };

// Everything that is wrong with the values, as [field, message]. old: the object that exists already.
export function invalid(o, old) {
  const bad = [];
  const say = (field, m) => bad.push([field, m]);
  const need = (field) => say(field, 'Required value');
  const val = (field, v, m) => say(field, `Invalid value: ${J(v)}: ${m}`);
  const oneOf = (field, v, all) => { if (v != null && !all.includes(v)) say(field, `Unsupported value: ${J(v)}: supported values: ${all.map(J).join(', ')}`); };
  const port = (field, v) => { if (!(v >= 1 && v <= 65535)) val(field, v ?? 0, 'must be between 1 and 65535, inclusive'); };
  const labels = (l, p) => { for (const v of Object.values(l ?? {})) if (v && !/^[A-Za-z0-9]([-A-Za-z0-9_.]*[A-Za-z0-9])?$/.test(v)) val(p, v, VALUE); };
  const { name } = o.metadata;
  if (o.kind === 'Service' ? !is.l1035(name) : o.kind === 'Namespace' ? !is.label(name) : !is.sub(name)) val('metadata.name', name, o.kind === 'Service' ? L1035 : o.kind === 'Namespace' ? LABEL : SUB);
  labels(o.metadata.labels, 'metadata.labels');
  const pod = (s, p, restart) => {
    const names = [];
    (s?.volumes ?? []).forEach((v, i) => {
      if (!v.name) need(`${p}.volumes[${i}].name`); else if (!is.label(v.name)) val(`${p}.volumes[${i}].name`, v.name, LABEL); else if (names.includes(v.name)) say(`${p}.volumes[${i}].name`, `Duplicate value: ${J(v.name)}`);
      names.push(v.name);
      if (Object.keys(v).length < 2) say(`${p}.volumes[${i}]`, 'Required value: must specify a volume type');
      if (v.persistentVolumeClaim && !v.persistentVolumeClaim.claimName) need(`${p}.volumes[${i}].persistentVolumeClaim.claimName`);
      if (v.configMap && !v.configMap.name) need(`${p}.volumes[${i}].configMap.name`);
      if (v.secret && !v.secret.secretName) need(`${p}.volumes[${i}].secret.secretName`);
    });
    if (!s?.containers?.length) need(`${p}.containers`);
    const seen = [];
    (s?.containers ?? []).forEach((c, i) => {
      const q = `${p}.containers[${i}]`;
      if (!c?.name) need(`${q}.name`); else if (!is.label(c.name)) val(`${q}.name`, c.name, LABEL); else if (seen.includes(c.name)) say(`${q}.name`, `Duplicate value: ${J(c.name)}`);
      seen.push(c?.name);
      if (!c?.image) need(`${q}.image`); else if (c.image !== c.image.trim()) val(`${q}.image`, c.image, 'must not have leading or trailing whitespace');
      oneOf(`${q}.imagePullPolicy`, c?.imagePullPolicy, ['Always', 'IfNotPresent', 'Never']);
      (c?.ports ?? []).forEach((x, j) => { if (x.containerPort == null) need(`${q}.ports[${j}].containerPort`); else port(`${q}.ports[${j}].containerPort`, x.containerPort); oneOf(`${q}.ports[${j}].protocol`, x.protocol, ['SCTP', 'TCP', 'UDP']); });
      (c?.env ?? []).forEach((e, j) => { if (!e.name) need(`${q}.env[${j}].name`); else if (/=/.test(e.name)) val(`${q}.env[${j}].name`, e.name, ENV); if (e.value && e.valueFrom) val(`${q}.env[${j}].valueFrom`, '', 'may not be specified when `value` is not empty'); });
      for (const [r, v] of Object.entries(c?.resources?.requests ?? {})) { const l = c.resources.limits?.[r]; if (l != null && amount(v) > amount(l)) val(`${q}.resources.requests`, String(v), `must be less than or equal to ${r} limit of ${l}`); }
      for (const w of ['limits', 'requests']) for (const r of Object.keys(c?.resources?.[w] ?? {})) if (!/^(cpu|memory|ephemeral-storage|hugepages-.+)$|\//.test(r)) val(`${q}.resources.${w}[${r}]`, r, 'must be a standard resource type or fully qualified');
      (c?.volumeMounts ?? []).forEach((m, j) => { if (!m.name) need(`${q}.volumeMounts[${j}].name`); else if (!names.includes(m.name)) say(`${q}.volumeMounts[${j}].name`, `Not found: ${J(m.name)}`); if (!m.mountPath) need(`${q}.volumeMounts[${j}].mountPath`); });
      for (const k of ['livenessProbe', 'readinessProbe', 'startupProbe']) {
        const b = c?.[k];
        if (!b) continue;
        const h = b.httpGet ?? b.tcpSocket;
        if (!h && !b.exec && !b.grpc) say(`${q}.${k}`, 'Required value: must specify a handler type');
        const where = `${q}.${k}.${b.httpGet ? 'httpGet' : 'tcpSocket'}`;
        if (h && typeof h.port !== 'string') port(`${where}.port`, h.port); else if (h && !/[a-z]/.test(h.port)) val(`${where}.port`, h.port, 'must contain at least one letter (a-z)');
        if (b.successThreshold > 1 && k !== 'readinessProbe') val(`${q}.${k}.successThreshold`, b.successThreshold, 'must be 1');
      }
    });
    if (restart === 'job') { if (!['OnFailure', 'Never'].includes(s?.restartPolicy)) say(`${p}.restartPolicy`, s?.restartPolicy ? `Unsupported value: ${J(s.restartPolicy)}: supported values: "OnFailure", "Never"` : 'Required value: valid values: "OnFailure", "Never"'); }
    else oneOf(`${p}.restartPolicy`, s?.restartPolicy, restart ? ['Always'] : ['Always', 'OnFailure', 'Never']);
  };
  const tmpl = (t, p, r) => { labels(t?.metadata?.labels, `${p}.metadata.labels`); pod(t?.spec, `${p}.spec`, r); };
  const s = o.spec ?? {};
  if (o.kind === 'Pod') pod(s, 'spec');
  if (o.kind === 'Deployment') {
    const sel = s.selector?.matchLabels;
    if (!s.selector) need('spec.selector'); else if (!sel || !Object.keys(sel).length) { if (!s.selector.matchExpressions) val('spec.selector', s.selector, 'empty selector is invalid for deployment'); }
    if (s.replicas < 0) val('spec.replicas', s.replicas, 'must be greater than or equal to 0');
    if (!sel || !matches(sel, s.template?.metadata?.labels)) say('spec.template.metadata.labels', `Invalid value: ${s.template?.metadata?.labels ? J(sorted(s.template.metadata.labels)) : 'null'}: \`selector\` does not match template \`labels\``);
    tmpl(s.template, 'spec.template', true);
    oneOf('spec.strategy.type', s.strategy?.type, ['Recreate', 'RollingUpdate']);
    if (old && sel && !sameValue(old.spec.selector, s.selector)) val('spec.selector', sorted(s.selector), 'field is immutable');
  }
  if (o.kind === 'Job') { if (!s.template) need('spec.template'); tmpl(s.template, 'spec.template', 'job'); if (old && !sameValue(old.spec.template, s.template)) say('spec.template', `Invalid value: ${J(sorted(s.template))}: field is immutable`); }
  if (o.kind === 'CronJob') {
    if (!s.schedule) need('spec.schedule'); else { const n = s.schedule.trim().split(/\s+/); const m = cronFault(s.schedule); if (m) val('spec.schedule', s.schedule, n.length !== 5 && !s.schedule.startsWith('@') ? `expected exactly 5 fields, found ${n.length}: [${n.join(' ')}]` : m); }
    tmpl(s.jobTemplate?.spec?.template, 'spec.jobTemplate.spec.template', 'job');
  }
  if (o.kind === 'Service') {
    oneOf('spec.type', s.type, ['ClusterIP', 'ExternalName', 'LoadBalancer', 'NodePort']);
    if (!s.ports?.length && s.type !== 'ExternalName') need('spec.ports');
    (s.ports ?? []).forEach((p, i) => {
      if (s.ports.length > 1 && !p.name) need(`spec.ports[${i}].name`);
      port(`spec.ports[${i}].port`, p.port);
      if (typeof p.targetPort === 'number') port(`spec.ports[${i}].targetPort`, p.targetPort);
      if (p.nodePort && (s.type ?? 'ClusterIP') === 'ClusterIP') say(`spec.ports[${i}].nodePort`, "Forbidden: may not be used when `type` is 'ClusterIP'");
      else if (p.nodePort && (p.nodePort < 30000 || p.nodePort > 32767)) val(`spec.ports[${i}].nodePort`, p.nodePort, 'provided port is not in the valid range. The range of valid ports is 30000-32767');
    });
    labels(s.selector, 'spec.selector');
  }
  if (o.kind === 'Ingress') {
    if (!s.rules?.length && !s.defaultBackend) say('spec', 'Invalid value: []: either `defaultBackend` or `rules` must be specified');
    (s.rules ?? []).forEach((r, i) => {
      if (r.host && !is.sub(r.host.replace(/^\*\./, ''))) val(`spec.rules[${i}].host`, r.host, SUB);
      if (r.http && !r.http.paths?.length) need(`spec.rules[${i}].http.paths`);
      (r.http?.paths ?? []).forEach((p, j) => {
        const q = `spec.rules[${i}].http.paths[${j}]`;
        if (!p.pathType) say(`${q}.pathType`, 'Required value: pathType must be specified'); else oneOf(`${q}.pathType`, p.pathType, ['Exact', 'ImplementationSpecific', 'Prefix']);
        if (p.pathType !== 'ImplementationSpecific' && !p.path?.startsWith('/')) val(`${q}.path`, p.path ?? '', 'must be an absolute path');
        const b = p.backend?.service;
        if (!b) { if (!p.backend?.resource) need(`${q}.backend`); return; }
        if (!b.name) need(`${q}.backend.service.name`);
        if (!b.port?.number && !b.port?.name) say(`${q}.backend`, 'Required value: port name or number is required');
      });
    });
  }
  if (o.kind === 'PersistentVolumeClaim') {
    if (!s.accessModes?.length) say('spec.accessModes', 'Required value: at least 1 access mode is required');
    (s.accessModes ?? []).forEach((m) => oneOf('spec.accessModes', m, ['ReadOnlyMany', 'ReadWriteMany', 'ReadWriteOnce', 'ReadWriteOncePod']));
    if (s.resources?.requests?.storage == null) need('spec.resources[storage]');
    if (old && !sameValue({ ...old.spec, resources: 0 }, { ...s, storageClassName: s.storageClassName ?? old.spec.storageClassName, resources: 0 })) say('spec', 'Forbidden: spec is immutable after creation except resources.requests and volumeAttributesClassName for bound claims');
    else if (old && amount(s.resources?.requests?.storage) < amount(old.spec.resources.requests.storage)) say('spec.resources.requests.storage', 'Forbidden: field can not be less than status.capacity');
  }
  return bad;
}
export const wordInvalid = (kind, name, bad) => `The ${kind} "${name}" is invalid: ${bad.length > 1 ? `\n${bad.map(([f, m]) => `* ${f}: ${m}`).join('\n')}` : `${bad[0][0]}: ${bad[0][1]}`}`;

// ---- cron -------------------------------------------------------------------------------------

const RANGE = [[0, 59], [0, 23], [1, 31], [1, 12], [0, 6]];
const EVERY = { '@hourly': '0 * * * *', '@daily': '0 0 * * *', '@midnight': '0 0 * * *', '@weekly': '0 0 * * 0', '@monthly': '0 0 1 * *', '@yearly': '0 0 1 1 *', '@annually': '0 0 1 1 *' };
const NAMED = [null, null, null, 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' '), 'sun mon tue wed thu fri sat'.split(' ')];
function cronField(text, i) {
  const [lo, hi] = RANGE[i];
  const num = (x) => { const k = NAMED[i]?.indexOf(x.toLowerCase()) ?? -1; if (k >= 0) return k + (i === 3 ? 1 : 0); if (!/^\d+$/.test(x)) throw new Error(`failed to parse int from ${x}: strconv.Atoi: parsing ${J(x)}: invalid syntax`); return Number(x); };
  const all = new Set();
  for (const part of text.split(',')) {
    const [range, step] = part.split('/');
    let [a, b] = range === '*' || range === '?' ? [lo, hi] : range.split('-').map(num);
    b ??= step ? hi : a;
    if (b > hi) throw new Error(`end of range (${b}) above maximum (${hi}): ${part}`);
    if (a < lo) throw new Error(`beginning of range (${a}) below minimum (${lo}): ${part}`);
    if (a > b) throw new Error(`beginning of range (${a}) beyond end of range (${b}): ${part}`);
    const by = step ? num(step) : 1;
    if (!by) throw new Error(`step of range should be a positive number: ${part}`);
    for (; a <= b; a += by) all.add(a);
  }
  return all;
}
const cronFault = (s) => { try { const f = (EVERY[s] ?? s).trim().split(/\s+/); if (f.length !== 5) return `unrecognized descriptor: ${s}`; f.forEach(cronField); return null; } catch (e) { return e.message; } };
// Is it time in this minute?
export function cronDue(schedule, d) {
  const f = (EVERY[schedule] ?? schedule).trim().split(/\s+/);
  const [m, h, day, mon, week] = f.map(cronField);
  const days = f[2] === '*' || f[4] === '*' ? day.has(d.getUTCDate()) && week.has(d.getUTCDay()) : day.has(d.getUTCDate()) || week.has(d.getUTCDay());
  return m.has(d.getUTCMinutes()) && h.has(d.getUTCHours()) && mon.has(d.getUTCMonth() + 1) && days;
}
