// The tables of kubectl get and the pages of kubectl describe, with the columns of the real server.
import { table } from './util.js';
import { toYaml } from './manifest.js';
import { decodeSecret, endpoints, readyOf, target, usage } from './k8s.js';

// One tick is 20 seconds.
export function age(ticks) {
  const s = Math.max(0, Math.round(ticks * 20));
  const two = (a, u, b, v) => `${a}${u}${b ? `${b}${v}` : ''}`;
  if (s < 120) return `${s}s`;
  if (s < 600) return two(Math.floor(s / 60), 'm', s % 60, 's');
  if (s < 10800) return `${Math.floor(s / 60)}m`;
  if (s < 28800) return two(Math.floor(s / 3600), 'h', Math.floor((s % 3600) / 60), 'm');
  if (s < 172800) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
const pairs = (l, none = '<none>') => Object.entries(l ?? {}).map((x) => x.join('=')).join(',') || none;
export const clusterIp = (s) => (s.spec.clusterIP ? s.spec.clusterIP : `10.96.${s.metadata.name.length * 7 % 250}.${10 + s.metadata.name.charCodeAt(0)}`);
const hosts = (i) => (i.spec.rules ?? []).map((r) => r.host ?? '*').join(',') || '*';
const modes = (p) => (p.spec.accessModes ?? []).map((m) => m.replace(/[a-z]/g, '').replace('RWOP', 'RWOP')).join(',');
export const jobState = (j) => (j.status.done ? 'Complete' : j.status.dead ? 'Failed' : 'Running');

export function rows(w, kind, items, wide) {
  const k = w.k8s;
  const old = (o) => age(w.tick - (o.born ?? k.born?.[`${kind}/${o.metadata?.namespace ?? ''}/${o.metadata?.name}`] ?? 0));
  const port = (s) => s.spec.ports?.map((p) => `${p.port}${p.nodePort ? `:${p.nodePort}` : ''}/TCP`).join(',') ?? '<none>';
  const images = (cs) => [cs.map((c) => c.name).join(','), cs.map((c) => c.image).join(',')];
  const T = {
    Pod: [['NAME', 'READY', 'STATUS', 'RESTARTS', 'AGE', ...(wide ? ['IP', 'NODE', 'NOMINATED NODE', 'READINESS GATES'] : [])], (p) => { const n = p.spec.containers.length; return [p.name, `${p.ready ? n : 0}/${n}`, p.term === 'OOMKilled' && p.restarts % 2 ? 'OOMKilled' : p.status, p.restarts ? `${p.restarts} (${age(1)} ago)` : '0', age(w.tick - p.born), ...(wide ? [p.node ? p.ip : '<none>', p.node ?? '<none>', '<none>', '<none>'] : [])]; }],
    Deployment: [['NAME', 'READY', 'UP-TO-DATE', 'AVAILABLE', 'AGE', ...(wide ? ['CONTAINERS', 'IMAGES', 'SELECTOR'] : [])], (d) => { const r = readyOf(k, d); return [d.metadata.name, `${r.ready}/${d.spec.replicas}`, r.updated, r.ready, old(d), ...(wide ? [...images(d.spec.template.spec.containers), pairs(d.spec.selector.matchLabels)] : [])]; }],
    ReplicaSet: [['NAME', 'DESIRED', 'CURRENT', 'READY', 'AGE'], (r) => [r.metadata.name, r.n, r.n, r.ready, age(w.tick - (r.since ?? 0))]],
    Service: [['NAME', 'TYPE', 'CLUSTER-IP', 'EXTERNAL-IP', 'PORT(S)', 'AGE', ...(wide ? ['SELECTOR'] : [])], (s) => [s.metadata.name, s.spec.type ?? 'ClusterIP', clusterIp(s), s.spec.type === 'LoadBalancer' ? '<pending>' : '<none>', port(s), old(s), ...(wide ? [pairs(s.spec.selector)] : [])]],
    EndpointSlice: [['NAME', 'ADDRESSTYPE', 'PORTS', 'ENDPOINTS', 'AGE'], (s) => { const of = s.metadata.labels['kubernetes.io/service-name']; const ps = endpoints(w, s); return [s.metadata.name, 'IPv4', ps.length ? s.spec.ports.map((p) => target(p, ps[0])).join(',') : '<unset>', ps.map((p) => p.ip).join(',') || '<unset>', age(w.tick - (k.born?.[`Service/${s.metadata.namespace}/${of}`] ?? 0))]; }],
    Endpoints: [['NAME', 'ENDPOINTS', 'AGE'], (s) => [s.metadata.name, endpoints(w, s).map((p) => `${p.ip}:${target(s.spec.ports[0], p)}`).join(',') || '<none>', age(w.tick - (k.born?.[`Service/${s.metadata.namespace}/${s.metadata.name}`] ?? 0))]],
    ConfigMap: [['NAME', 'DATA', 'AGE'], (c) => [c.metadata.name, Object.keys(c.data ?? {}).length, old(c)]],
    Secret: [['NAME', 'TYPE', 'DATA', 'AGE'], (c) => [c.metadata.name, c.type ?? 'Opaque', Object.keys(c.data ?? {}).length, old(c)]],
    Namespace: [['NAME', 'STATUS', 'AGE'], (n) => [n.metadata.name, 'Active', old(n)]],
    Node: [['NAME', 'STATUS', 'ROLES', 'AGE', 'VERSION'], (n) => [n.metadata.name, (n.ready ? 'Ready' : 'NotReady') + (n.cordoned ? ',SchedulingDisabled' : ''), '<none>', age(w.tick + 25920), 'v1.36.1']],
    Ingress: [['NAME', 'CLASS', 'HOSTS', 'ADDRESS', 'PORTS', 'AGE'], (i) => [i.metadata.name, i.spec.ingressClassName ?? 'nginx', hosts(i), '192.0.2.10', 80, old(i)]],
    NetworkPolicy: [['NAME', 'POD-SELECTOR', 'AGE'], (n) => [n.metadata.name, pairs(n.spec.podSelector?.matchLabels), old(n)]],
    PersistentVolumeClaim: [['NAME', 'STATUS', 'VOLUME', 'CAPACITY', 'ACCESS MODES', 'STORAGECLASS', 'VOLUMEATTRIBUTESCLASS', 'AGE'], (p) => [p.metadata.name, p.term ? 'Terminating' : p.pv ? 'Bound' : 'Pending', p.pv ?? '', p.pv ? p.spec.resources.requests.storage : '', p.pv ? modes(p) : '', p.spec.storageClassName ?? 'standard', '<unset>', old(p)]],
    PersistentVolume: [['NAME', 'CAPACITY', 'ACCESS MODES', 'RECLAIM POLICY', 'STATUS', 'CLAIM', 'STORAGECLASS', 'AGE'], (p) => [p.pv, p.spec.resources.requests.storage, modes(p), 'Delete', 'Bound', `${p.metadata.namespace}/${p.metadata.name}`, 'standard', age(w.tick - (k.born?.[`PersistentVolumeClaim/${p.metadata.namespace}/${p.metadata.name}`] ?? 0))]],
    StorageClass: [['NAME', 'PROVISIONER', 'RECLAIMPOLICY', 'VOLUMEBINDINGMODE', 'ALLOWVOLUMEEXPANSION', 'AGE'], () => ['standard (default)', 'k8s.io/minikube-hostpath', 'Delete', 'Immediate', 'false', age(w.tick + 25920)]],
    Job: [['NAME', 'STATUS', 'COMPLETIONS', 'DURATION', 'AGE', ...(wide ? ['CONTAINERS', 'IMAGES', 'SELECTOR'] : [])], (j) => [j.metadata.name, jobState(j), `${j.status.ok}/${j.spec.completions ?? 1}`, j.status.done ? `${3 + ((j.status.end - (k.born?.[`Job/${j.metadata.namespace}/${j.metadata.name}`] ?? 0)) * 20)}s` : old(j), old(j), ...(wide ? [...images(j.spec.template.spec.containers), `batch.kubernetes.io/job-name=${j.metadata.name}`] : [])]],
    CronJob: [['NAME', 'SCHEDULE', 'TIMEZONE', 'SUSPEND', 'ACTIVE', 'LAST SCHEDULE', 'AGE'], (c) => [c.metadata.name, c.spec.schedule, '<none>', c.spec.suspend ? 'True' : 'False', Object.values(k.objs).filter((j) => j.kind === 'Job' && j.owner === c.metadata.name && j.metadata.namespace === c.metadata.namespace && jobState(j) === 'Running').length, c.status.last == null ? '<none>' : age(w.tick - c.status.last), old(c)]],
    Event: [['LAST SEEN', 'TYPE', 'REASON', 'OBJECT', 'MESSAGE'], (e) => [age(w.tick - (e.tick ?? 0)), e.type, e.reason, e.obj, e.msg]],
  }[kind];
  return [T[0], ...items.map(T[1])];
}

const stamp = (w, tick) => { const d = new Date(w.now().getTime() - (w.tick - tick) * 20000); return `${d.toUTCString().slice(0, 25).replace(',', ',')} +0000`; };

export function describe(w, kind, o) {
  const k = w.k8s;
  const events = (obj) => { const e = k.events.filter((x) => x.obj === obj && x.ns === (o.ns ?? o.metadata?.namespace)).slice(-8); return e.length ? `Events:\n${table([['  Type', 'Reason', 'Age', 'From', 'Message'], ['  ----', '------', '----', '----', '-------'], ...e.map((x) => [`  ${x.type}`, x.reason, x.count > 1 ? `${age(w.tick - (x.tick ?? 0))} (x${x.count} over ${age(w.tick - (x.first ?? 0))})` : age(w.tick - (x.tick ?? 0)), x.reason === 'Scheduled' || x.reason === 'FailedScheduling' ? 'default-scheduler' : /^(Job|Successful|Completed|SawCompleted)/.test(x.reason) ? (kind === 'CronJob' ? 'cronjob-controller' : 'job-controller') : 'kubelet', x.msg])])}` : 'Events:  <none>\n'; };
  // Labels stand below each other, one per line.
  const below = (l, n) => Object.entries(l ?? {}).map((x) => x.join('=')).join(`\n${' '.repeat(n)}`) || '<none>';
  const head = (rowsOf) => { const n = Math.max(...rowsOf.map(([a]) => a.length)) + 3; return rowsOf.map(([a, b]) => `${`${a}:`.padEnd(n)}${b == null || typeof b === 'object' ? below(b, n) : b}\n`).join(''); };
  const m = o.metadata ?? {};
  const base = [['Name', m.name], ['Namespace', m.namespace]];
  const probe = (n, p, c) => (p ? `    ${`${n}:`.padEnd(11)} ${p.httpGet ? `http-get http://:${p.httpGet.port}${p.httpGet.path ?? '/'}` : p.tcpSocket ? `tcp-socket :${p.tcpSocket.port}` : 'exec'} delay=${p.initialDelaySeconds ?? 0}s timeout=${p.timeoutSeconds ?? 1}s period=${p.periodSeconds ?? 10}s successThreshold=${p.successThreshold ?? 1} failureThreshold=${p.failureThreshold ?? 3}\n` : '');
  const amounts = (t, r) => (r && Object.keys(r).length ? `    ${t}:\n${Object.entries(r).sort().map(([a, b]) => `      ${`${a}:`.padEnd(8)}  ${b}\n`).join('')}` : '');
  const from = (e) => (e.valueFrom?.configMapKeyRef ? `<set to the key '${e.valueFrom.configMapKeyRef.key}' of config map '${e.valueFrom.configMapKeyRef.name}'>` : e.valueFrom?.secretKeyRef ? `<set to the key '${e.valueFrom.secretKeyRef.key}' in secret '${e.valueFrom.secretKeyRef.name}'>` : '');
  const container = (c, p) => {
    const st = !p ? '' : p.status === 'Running' ? '    State:          Running\n' : p.job && p.term ? `    State:          Terminated\n      Reason:       ${p.term}\n      Exit Code:    ${p.exit}\n` : `    State:          Waiting\n      Reason:       ${p.status}\n${p.term ? `    Last State:     Terminated\n      Reason:       ${p.term}\n      Exit Code:    ${p.exit}\n` : ''}`;
    const vals = c.env ?? [];
    return `  ${c.name}:\n    Image:          ${c.image}\n    Port:           ${c.ports?.length ? c.ports.map((x) => `${x.containerPort}/TCP`).join(', ') : '<none>'}\n${c.command ? `    Command:\n${c.command.map((x) => `      ${x}\n`).join('')}` : ''}${c.args ? `    Args:\n${c.args.map((x) => `      ${x}\n`).join('')}` : ''}${st}${p ? `    Ready:          ${p.ready ? 'True' : 'False'}\n    Restart Count:  ${p.restarts}\n` : ''}${amounts('Limits', c.resources?.limits)}${amounts('Requests', c.resources?.requests ?? c.resources?.limits)}${probe('Liveness', c.livenessProbe)}${probe('Readiness', c.readinessProbe)}${probe('Startup', c.startupProbe)}${c.envFrom?.length ? `    Environment Variables from:\n${c.envFrom.map((x) => `      ${(x.configMapRef ?? x.secretRef).name}  ${x.configMapRef ? 'ConfigMap' : 'Secret'}  Optional: false\n`).join('')}` : ''}${vals.length ? `    Environment:\n${vals.map((e) => `      ${e.name}:  ${e.value ?? from(e)}\n`).join('')}` : '    Environment:    <none>\n'}${c.volumeMounts?.length ? `    Mounts:\n${c.volumeMounts.map((x) => `      ${x.mountPath} from ${x.name} (rw)\n`).join('')}` : '    Mounts:         <none>\n'}`;
  };
  const volumes = (s) => (s.volumes?.length ? `Volumes:\n${s.volumes.map((v) => `  ${v.name}:\n    Type:  ${v.persistentVolumeClaim ? `PersistentVolumeClaim (a reference to a PersistentVolumeClaim in the same namespace)\n    ClaimName:  ${v.persistentVolumeClaim.claimName}` : v.configMap ? `ConfigMap (a volume populated by a ConfigMap)\n    Name:  ${v.configMap.name}` : v.secret ? `Secret (a volume populated by a Secret)\n    SecretName:  ${v.secret.secretName}` : "EmptyDir (a temporary directory that shares a pod's lifetime)"}\n`).join('')}` : '');
  const template = (t) => `Pod Template:\n  Labels:  ${below(t.metadata?.labels, 11)}\n  Containers:\n${t.spec.containers.map((c) => container(c)).join('').replace(/^/gm, ' ').trimEnd()}\n`;
  const kinds = {
    Pod: () => `${head([['Name', o.name], ['Namespace', o.ns], ['Node', o.node ?? '<none>'], ['Labels', o.labels], ['Status', { Completed: 'Succeeded', Error: 'Failed' }[o.status] ?? (o.status === 'Pending' || /Image|Config|Creating/.test(o.status) ? 'Pending' : 'Running')], ['IP', o.node ? o.ip : '']])}${o.owner ? `Controlled By:  ${o.job ? 'Job' : 'ReplicaSet'}/${o.owner}\n` : ''}Containers:\n${o.spec.containers.map((c) => container(c, o)).join('')}Conditions:\n  Type              Status\n  Ready             ${o.ready ? 'True' : 'False'}\n  PodScheduled      ${o.node ? 'True' : 'False'}\n${volumes(o.spec)}${head([['Node-Selectors', o.spec.nodeSelector]])}${events(`pod/${o.name}`)}`,
    Deployment: () => { const r = readyOf(k, o); return `${head([...base, ['Labels', m.labels], ['Selector', pairs(o.spec.selector.matchLabels)], ['Replicas', `${o.spec.replicas} desired | ${r.updated} updated | ${r.ps.length} total | ${r.ready} available | ${r.ps.length - r.ready} unavailable`], ['StrategyType', o.spec.strategy?.type ?? 'RollingUpdate']])}${template(o.spec.template)}`; },
    Service: () => head([...base, ['Labels', m.labels], ['Selector', pairs(o.spec.selector)], ['Type', o.spec.type ?? 'ClusterIP'], ['IP', clusterIp(o)], ...(o.spec.ports ?? []).flatMap((p) => [['Port', `${p.name ?? '<unset>'}  ${p.port}/TCP`], ['TargetPort', `${p.targetPort ?? p.port}/TCP`], ...(p.nodePort ? [['NodePort', `${p.name ?? '<unset>'}  ${p.nodePort}/TCP`]] : [])]), ['Endpoints', rows(w, 'Endpoints', [o])[1][1].replace('<none>', '')]]) + events(`service/${m.name}`),
    Node: () => { const u = usage(k, o.name); return `Name:          ${o.name}\nLabels:        ${pairs(m.labels)}\nTaints:        ${o.taint ? `${o.taint.key}=${o.taint.value}:NoSchedule` : o.cordoned ? 'node.kubernetes.io/unschedulable:NoSchedule' : '<none>'}\nUnschedulable: ${!!o.cordoned}\nReady:         ${o.ready}\nCapacity:      cpu ${o.cpu}m, memory ${o.mem}Mi\nAllocated:     cpu ${u.cpu}m, memory ${Math.round(u.mem)}Mi, pods ${u.pods}\n`; },
    Secret: () => `${head([...base, ['Labels', m.labels], ['Annotations', '<none>']])}\nType:  ${o.type ?? 'Opaque'}\n\nData\n====\n${Object.entries(o.data ?? {}).map(([a, b]) => `${a}:  ${decodeSecret(b).length} bytes`).join('\n')}\n`,
    ConfigMap: () => `${head([...base, ['Labels', m.labels], ['Annotations', '<none>']])}\nData\n====\n${Object.entries(o.data ?? {}).map(([a, b]) => `${a}:\n----\n${b}\n\n`).join('')}\nBinaryData\n====\n\n${events(`configmap/${m.name}`)}`,
    Ingress: () => `${head([['Name', m.name], ['Labels', m.labels], ['Namespace', m.namespace], ['Address', '192.0.2.10'], ['Ingress Class', o.spec.ingressClassName ?? 'nginx']])}Rules:\n  Host        Path  Backends\n  ----        ----  --------\n${(o.spec.rules ?? []).map((r) => `  ${r.host ?? '*'}  \n${(r.http?.paths ?? []).map((p) => { const s = k.objs[`Service/${m.namespace}/${p.backend.service.name}`]; const n = p.backend.service.port.number ?? p.backend.service.port.name; return `              ${p.path}   ${p.backend.service.name}:${n} (${s ? rows(w, 'Endpoints', [s])[1][1].replace('<none>', '') : `<error: services "${p.backend.service.name}" not found>`})\n`; }).join('')}`).join('')}${events(`ingress/${m.name}`)}`,
    PersistentVolumeClaim: () => `${head([...base, ['StorageClass', o.spec.storageClassName ?? 'standard'], ['Status', o.pv ? 'Bound' : 'Pending'], ['Volume', o.pv ?? ''], ['Capacity', o.pv ? o.spec.resources.requests.storage : ''], ['Access Modes', o.pv ? modes(o) : ''], ['Used By', k.pods.filter((p) => p.ns === m.namespace && (p.spec.volumes ?? []).some((v) => v.persistentVolumeClaim?.claimName === m.name)).map((p) => p.name).join('\n               ') || '<none>']])}${events(`persistentvolumeclaim/${m.name}`)}`,
    Job: () => { const ps = k.pods.filter((p) => p.owner === m.name && p.job && p.ns === m.namespace); const n = (s) => ps.filter((p) => p.status === s).length; return `${head([...base, ['Selector', `batch.kubernetes.io/job-name=${m.name}`], ['Labels', m.labels], ['Parallelism', o.spec.parallelism ?? 1], ['Completions', o.spec.completions ?? 1], ['Start Time', stamp(w, k.born?.[`Job/${m.namespace}/${m.name}`] ?? 0)], ['Pods Statuses', `${n('Running')} Active (${n('Running')} Ready) / ${o.status.ok} Succeeded / ${o.status.bad} Failed`]])}${template(o.spec.template)}${events(`job/${m.name}`)}`; },
    CronJob: () => `${head([...base, ['Labels', m.labels], ['Schedule', o.spec.schedule], ['Concurrency Policy', o.spec.concurrencyPolicy ?? 'Allow'], ['Suspend', o.spec.suspend ? 'True' : 'False'], ['Successful Job History Limit', o.spec.successfulJobsHistoryLimit ?? 3], ['Failed Job History Limit', o.spec.failedJobsHistoryLimit ?? 1]])}${template(o.spec.jobTemplate.spec.template)}${head([['Last Schedule Time', o.status.last == null ? '<unset>' : stamp(w, o.status.last)], ['Active Jobs', '<none>']])}${events(`cronjob/${m.name}`)}`,
  };
  return kinds[kind]?.() ?? toYaml(o);
}
