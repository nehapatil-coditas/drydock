// Records what the real kubectl prints for things it can do without a cluster: reading YAML files, and --dry-run=client.
// It never reaches a cluster. Its configuration points to a small fake server in this script, which only lists the kinds
// that exist and says "not found" to everything else.
// Run: node scripts/record-kubectl.mjs. The simulator is compared with the result in tests/kubectl.test.js.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cases } from '../tests/mistakes.js';

const pod = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: web\n  labels:\n    app: web\nspec:\n  containers:\n    - name: web\n      image: nginx:1.27-alpine\n      ports:\n        - containerPort: 80\n';
const swap = (a, b) => { if (!pod.includes(a)) throw new Error(a); return pod.replace(a, b); };
const YAML = {
  tab: swap('  name: web\n  l', '\tname: web\n  l'),
  'no space': swap('kind: Pod', 'kind:Pod'),
  'no space first': swap('apiVersion: v1', 'apiVersion:v1'),
  'no space deep': swap('image: nginx', 'image:nginx'),
  'no space name': swap('  name: web\n  l', '  name:web\n  l'),
  'no colon': swap('metadata:', 'metadata'),
  'no colon spec': swap('spec:', 'spec'),
  'no colon containers': swap('containers:', 'containers'),
  'no colon labels': swap('labels:', 'labels'),
  'no colon last': swap('ports:\n', 'ports\n'),
  'two colons': swap('kind: Pod', 'kind: Pod: x'),
  deeper: swap('  labels:', '    labels:'),
  'deeper image': swap('      image', '        image'),
  shallower: swap('      image', '     image'),
  'shallower labels': swap('  labels:', ' labels:'),
  'far shallower image': swap('      image', '   image'),
  'image at list': swap('      image', '    image'),
  'list key off': swap('    - name: web', '    name: web'),
  'dash without space': swap('- name: web', '-name: web'),
  'open quote': swap('name: web\n  l', 'name: "web\n  l'),
  'open single quote': swap('app: web', "app: 'web"),
  'open bracket': swap('      ports:\n        - containerPort: 80\n', '      args: ["a", "b"\n'),
  'open brace': swap('labels:\n    app: web', 'labels: { app: web'),
  'missing comma': swap('      ports:\n        - containerPort: 80\n', '      args: ["a" "b"]\n'),
  twice: swap('  name: web\n  l', '  name: web\n  name: site\n  l'),
  'percent': swap('app: web', 'app: %web'),
  'at sign': swap('app: web', 'app: @web'),
  'star': swap('app: web', 'app: *web'),
  'quote then text': swap('app: web', 'app: "web" site'),
  empty: '',
  comment: '# nothing yet\n',
  'only text': 'hello\n',
  'no kind': swap('kind: Pod\n', ''),
  'no version': swap('apiVersion: v1\n', ''),
  list: '- a\n- b\n',
  good: pod,
  'no kind and version': swap('apiVersion: v1\nkind: Pod\n', ''),
  'no name': swap('  name: web\n  l', '  l'),
  'two good': `${pod}---\napiVersion: v1\nkind: Service\nmetadata:\n  name: web\nspec:\n  ports:\n    - port: 80\n`,
  'second broken': `${pod}---\napiVersion: v1\nkind: Service\nmetadata\n  name: web\n`,
};
const GEN = [
  'create deployment web --image=nginx:1.27-alpine --dry-run=client -o yaml', 'create deployment web --image=shop/web:1.0 --replicas=3 --port=8080 --dry-run=client -o yaml', 'create deployment web --image=nginx --dry-run=client',
  'create deployment web --image=nginx --dry-run=client -o json', 'create deployment web --image=nginx --dry-run=client -o name',
  'run web --image=nginx:1.27-alpine --dry-run=client -o yaml', 'run web --image=nginx --port=80 --dry-run=client -o yaml', 'run web --image=nginx --dry-run=client', 'run web --image=busybox:1.36 --restart=Never --dry-run=client -o yaml -- sleep 60', 'run web --image=nginx --labels=app=web,tier=a --dry-run=client -o yaml', 'run web --image=busybox:1.36 --command --dry-run=client -o yaml -- sleep 60',
  'create service clusterip web --tcp=80:8080 --dry-run=client -o yaml', 'create service nodeport web --tcp=80 --dry-run=client -o yaml', 'create service clusterip web --dry-run=client -o yaml', 'create service',
  'create configmap c --from-literal=A=1 --from-literal=B=two --dry-run=client -o yaml', 'create configmap c --dry-run=client -o yaml', 'create secret generic s --from-literal=PASSWORD=hunter2 --dry-run=client -o yaml', 'create secret generic s --from-literal=PASSWORD --dry-run=client -o yaml', 'create namespace shop --dry-run=client -o yaml', 'create namespace shop --dry-run=client',
  'create job hello --image=busybox:1.36 --dry-run=client -o yaml -- echo hi', 'create job hello --image=busybox:1.36 --dry-run=client -o yaml', 'create job hello', 'create job', 'create job hello --image=busybox --dry-run=client',
  'create cronjob tidy --image=busybox:1.36 --dry-run=client -o yaml --schedule=*/5_*_*_*_* -- echo hi', 'create cronjob tidy', 'create cronjob tidy --image=busybox', 
  'create ingress shop --rule=shop.local/=web:80 --dry-run=client -o yaml', 'create ingress shop --rule=shop.local/*=web:80 --rule=shop.local/api*=api:8080 --dry-run=client -o yaml', 'create ingress shop --class=nginx --rule=shop.local/*=web:80 --dry-run=client -o yaml', 'create ingress shop', 'create ingress shop --rule=x', 'create ingress shop --default-backend=web:80 --dry-run=client -o yaml',
  'create deployment web', 'create deployment', 'create namespace', 'create configmap', 'create secret', 'create', 'create thing x', 'apply', 'apply -f nope.yaml', 'explain',
];
const KINDS = { v1: ['Pod', 'Service', 'ConfigMap', 'Secret', 'Namespace', 'PersistentVolumeClaim'], 'apps/v1': ['Deployment', 'StatefulSet', 'DaemonSet', 'ReplicaSet'], 'batch/v1': ['Job', 'CronJob'], 'networking.k8s.io/v1': ['Ingress', 'NetworkPolicy'] };
const plural = (k) => (/s$/.test(k) ? `${k}es` : /y$/.test(k) ? `${k.slice(0, -1)}ies` : `${k}s`).toLowerCase();
const root = (v) => (v === 'v1' ? '/api/v1' : `/apis/${v}`);
const pages = {
  '/api': { kind: 'APIVersions', versions: ['v1'] },
  '/apis': { kind: 'APIGroupList', apiVersion: 'v1', groups: Object.keys(KINDS).filter((v) => v !== 'v1').map((v) => { const x = { groupVersion: v, version: 'v1' }; return { name: v.split('/')[0], versions: [x], preferredVersion: x }; }) },
  '/openapi/v3': { paths: Object.fromEntries(Object.keys(KINDS).map((v) => [root(v).slice(1), { serverRelativeURL: `/openapi/v3${root(v)}` }])) },
};
for (const [v, kinds] of Object.entries(KINDS)) {
  pages[root(v)] = { kind: 'APIResourceList', apiVersion: 'v1', groupVersion: v, resources: kinds.map((k) => ({ name: plural(k), singularName: k.toLowerCase(), namespaced: k !== 'Namespace', kind: k, verbs: ['create', 'delete', 'get', 'list', 'patch', 'update'] })) };
  pages[`/openapi/v3${root(v)}`] = { openapi: '3.0.0', info: { title: 'x', version: '1' }, paths: Object.fromEntries(kinds.map((k) => [`${root(v)}/namespaces/{namespace}/${plural(k)}/{name}`, { patch: { parameters: [{ name: 'fieldValidation', in: 'query' }], 'x-kubernetes-group-version-kind': { group: v.includes('/') ? v.split('/')[0] : '', kind: k, version: 'v1' }, responses: {} } }])) };
}
// Objects that were created stay in this list. The names bad, one and three are refused, like a cluster does it.
const store = {};
let running = '';
pages.sample = { namespaces: { apiVersion: 'v1', kind: 'Namespace' }, deployments: { apiVersion: 'apps/v1', kind: 'Deployment' }, jobs: { apiVersion: 'batch/v1', kind: 'Job' } };
const status = (reason, code, message, details) => ({ kind: 'Status', apiVersion: 'v1', metadata: {}, status: 'Failure', reason, code, message, details });
const cause = (field, message) => ({ reason: 'FieldValueRequired', field, message });
const refused = {
  bad: status('BadRequest', 400, 'Pod in version "v1" cannot be handled as a Pod: strict decoding error: unknown field "spec.x"'),
  one: status('Invalid', 422, 'Pod "one" is invalid: spec.containers[0].image: Required value', { name: 'one', kind: 'Pod', causes: [cause('spec.containers[0].image', 'Required value')] }),
  three: status('Invalid', 422, 'Pod "three" is invalid: [a, b]', { name: 'three', kind: 'Pod', causes: [cause('spec.containers[0].name', 'Required value'), cause('spec.containers[0].image', 'Required value')] }),
};
const server = createServer((q, r) => {
  const path = q.url.split('?')[0];
  let body = '';
  q.on('data', (x) => { body += x; });
  q.on('end', () => {
    const say = (code, x) => { r.writeHead(code, { 'content-type': 'application/json' }); r.end(JSON.stringify(x)); };
    if (pages[path]) return say(200, pages[path]);
    // Some create commands send protobuf. The name is then taken from the command.
    const o = !body || q.method === 'DELETE' ? null : body.startsWith('{') ? JSON.parse(body) : { ...pages.sample[path.split('/').pop()], metadata: { name: running.split(' ')[2] } };
    const name = q.method === 'POST' ? o.metadata.name : path.split('/').pop();
    if (q.method === 'GET' && path.endsWith('/bad') && store.bad) return say(200, store.bad);
    if (o && refused[name]) return say(refused[name].code, refused[name]);
    if (q.method === 'POST' && store[name]) return say(409, status('AlreadyExists', 409, `pods "${name}" already exists`, { name, kind: 'pods' }));
    if (q.method === 'POST') { store[name] = { ...o, metadata: { ...o.metadata, namespace: 'default', uid: 'u', resourceVersion: '1' } }; return say(201, store[name]); }
    if (!store[name]) return say(404, status('NotFound', 404, `${path.split('/').at(-2)} "${name}" not found`, { name, kind: path.split('/').at(-2) }));
    if (q.method === 'PATCH') { store[name] = { ...store[name], spec: { ...store[name].spec, ...o.spec }, metadata: { ...store[name].metadata, resourceVersion: '2', annotations: { ...store[name].metadata.annotations, ...o.metadata?.annotations } } }; return say(200, store[name]); }
    if (q.method === 'DELETE') { delete store[name]; return say(200, { kind: 'Status', apiVersion: 'v1', status: 'Success', details: { name, kind: 'pods', uid: 'u' } }); }
    return say(200, store[name]);
  });
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const cwd = mkdtempSync(join(tmpdir(), 'kr-'));
writeFileSync(join(cwd, 'config'), `apiVersion: v1\nkind: Config\nclusters:\n- name: none\n  cluster:\n    server: http://127.0.0.1:${server.address().port}\ncontexts:\n- name: none\n  context:\n    cluster: none\n    user: none\ncurrent-context: none\nusers:\n- name: none\n  user: {}\n`);
const kubectl = (args) => new Promise((done) => {
  const p = spawn('kubectl', args, { cwd, env: { ...process.env, KUBECONFIG: join(cwd, 'config'), HOME: cwd, USERPROFILE: cwd } });
  let [out, err] = ['', ''];
  p.stdout.on('data', (x) => { out += x; });
  p.stderr.on('data', (x) => { err += x; });
  p.on('close', (code) => done({ out: out.replaceAll('\r', ''), err: err.replaceAll('\r', ''), code }));
});
async function pool(jobs, n = 6) {
  const res = [];
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < jobs.length) { const me = i++; res[me] = await jobs[me](); } }));
  return res;
}
const names = Object.keys(YAML);
names.forEach((n, i) => writeFileSync(join(cwd, `f${i}.yaml`), YAML[n]));
const yaml = await pool(names.map((n, i) => async () => { const r = await kubectl(['apply', '--dry-run=client', '-f', `f${i}.yaml`]); return { name: n, text: YAML[n], ...r, out: r.out.replaceAll(`f${i}.yaml`, 'x.yaml'), err: r.err.replaceAll(`f${i}.yaml`, 'x.yaml') }; }));
const gen = await pool(GEN.map((cmd) => async () => ({ cmd: cmd.replace('*/5_*_*_*_*', '"*/5 * * * *"'), ...await kubectl(cmd.split(' ').map((x) => x.replace('*/5_*_*_*_*', '*/5 * * * *'))) })));
const mistakes = Object.fromEntries(await pool(cases.map((c, i) => async () => { writeFileSync(join(cwd, `m${i}.yaml`), c.text); const r = await kubectl(['apply', '--validate=false', '--dry-run=client', '-f', `m${i}.yaml`]); return [c.id, /error parsing \S+: (.*)/.exec(r.err)?.[1] ?? '']; })));
// These run one after the other, because each one depends on the one before.
const as = (n, more = '') => pod.replace('name: web\n  l', `name: ${n}\n  l`) + more;
const live = [];
for (const [cmd, text] of [['apply -f x.yaml', pod], ['apply -f x.yaml', pod], ['apply -f x.yaml', pod.replace('1.27', '1.26')], ['create -f x.yaml', pod], ['delete -f x.yaml', pod], ['delete -f x.yaml', pod], ['create -f x.yaml', pod], ['apply -f x.yaml', pod], ['delete pod web'], ['delete pod web'], ['delete pod/web'], ['delete pods'],
  ['apply -f x.yaml', as('bad')], ['create -f x.yaml', as('bad')], ['apply -f x.yaml', as('one')], ['create -f x.yaml', as('three')], ['apply -f x.yaml', `${as('bad')}---\n${as('one')}---\n${pod}`], ['apply -f x.yaml', pod.replace('  name: web\n  l', '  l')], ['create -f x.yaml', pod.replace('  name: web\n  l', '  l')],
  ['create namespace shop'], ['delete namespace shop'], ['create deployment web --image=nginx'], ['delete deployment web'], ['create job j --image=busybox'], ['delete job j'], ['get nope'], ['get pod nope'], ['get pods/nope'], ['describe pod nope'], ['delete pod a b'], ['create job j --from=cronjob/nope'], ['create job j --from=job/nope'], ['explain nope']]) {
  if (text) writeFileSync(join(cwd, 'x.yaml'), text);
  running = cmd;
  live.push({ cmd, ...(text ? { text } : {}), ...await kubectl(cmd.split(' ')) });
}
store.bad = JSON.parse(JSON.stringify({ apiVersion: 'v1', kind: 'Pod', metadata: { name: 'bad', namespace: 'default', annotations: { 'kubectl.kubernetes.io/last-applied-configuration': '{"apiVersion":"v1","kind":"Pod","metadata":{"annotations":{},"labels":{"app":"web"},"name":"bad","namespace":"default"},"spec":{"containers":[{"image":"nginx:1.26","name":"web"}]}}\n' } }, spec: { containers: [{ name: 'web', image: 'nginx:1.26' }] } }));
writeFileSync(join(cwd, 'x.yaml'), as('bad'));
live.push({ cmd: 'apply -f x.yaml', text: as('bad'), exists: true, ...await kubectl(['apply', '-f', 'x.yaml']) });
server.close();
rmSync(cwd, { recursive: true, force: true });
writeFileSync(new URL('../tests/fixtures/kubectl.json', import.meta.url), `${JSON.stringify({ yaml, gen, live, mistakes }, null, 1)}\n`);
console.log(`${yaml.length + cases.length} files, ${gen.length + live.length} commands`);
