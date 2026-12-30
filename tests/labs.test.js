// Replays every published solution. A lab ships only if it starts unsolved and its solution really solves it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TRACKS, incidents, ALL, sandbox, createWorld, act } from '../public/js/labs/index.js';

test('lab IDs are unique and content has no em dashes', () => {
  assert.equal(new Set(ALL.map((l) => l.id)).size, ALL.length);
  for (const l of ALL) assert.ok(!JSON.stringify(l).includes('\u2014'), l.id);
});

for (const t of TRACKS) for (const lab of t.labs) test(`${t.name}: ${lab.title}`, () => {
  const w = createWorld(lab);
  lab.steps.forEach((s, i) => {
    assert.ok(!s.check(w), `step ${i + 1} is already complete before it is attempted`);
    const log = s.solve.map((a) => { const r = act(w, a); return `$ ${a.edit ?? a}\n${r.out}${r.err}`; });
    assert.ok(s.check(w), `step ${i + 1} is not complete after its solution\n${log.join('\n')}`);
    assert.ok(s.hint && s.note, `step ${i + 1} needs a hint and a note`);
  });
});

for (const inc of incidents) test(`Incident: ${inc.title}`, () => {
  const w = createWorld(inc);
  assert.ok(!inc.goals.every((g) => g.check(w)), 'the incident is already resolved at the start');
  const log = inc.solve.map((a) => { const r = act(w, a); return `$ ${a.edit ?? a}\n${r.out}${r.err}`; });
  for (const g of inc.goals) assert.ok(g.check(w), `goal not met: ${g.text}\n${log.join('\n')}`);
});

test('the sandbox starts and its tools work together', () => {
  const w = createWorld(sandbox);
  for (const c of ['docker build -t app:1 .', 'docker run -d --name app -p 3000:3000 app:1', 'curl -f localhost:3000', 'kubectl create deployment web --image=shop/web:1.0', 'kubectl rollout status deploy/web', 'cd ~/infra', 'terraform init', 'terraform apply -auto-approve', 'cd ~/app', 'git commit --allow-empty -m go', 'git push', 'gh run view']) {
    const r = w.exec(c);
    assert.equal(r.code, 0, `${c}\n${r.out}${r.err}`);
  }
});

test('replaying the same commands gives the same world', () => {
  const lab = ALL.find((l) => l.id === 'cd-deploy');
  const run = () => { const w = createWorld(lab); lab.steps.flatMap((s) => s.solve).forEach((a) => act(w, a)); return JSON.stringify([w.fs.nodes, w.k8s, w.docker, w.seen]); };
  assert.equal(run(), run());
});

// A learner's own way must count too. Earlier steps use the published solution, then the step is solved differently.
const DF = '/home/dev/shop/Dockerfile';
const ORDERS = '/home/dev/manifests/orders.yaml';
const solved = (id) => ALL.find((l) => l.id === id).steps.flatMap((s) => s.solve);
const lastEdit = (id, path) => solved(id).findLast((a) => a.edit === path);
const OTHER_WAYS = [
  ['docker-run', 3, ['docker exec web ls -l /usr/share/nginx/html']],
  ['docker-build', 2, ["sed -i 's/Hello from the shop/Good morning/' server.js", { edit: DF, content: 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nRUN npm ci\nCMD ["node", "server.js"]\n' }, 'docker build -t shop:2 .', 'docker rm -f shop', 'docker run -d --name shop -p 3000:3000 shop:2']],
  ['docker-build', 3, [{ edit: DF, content: 'FROM node:22-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci\nCOPY ./ ./\nCMD ["node", "server.js"]\n' }, 'docker build -t shop:3 .']],
  ['docker-build', 4, ["sed -i 's/Hello from the shop/Hello everyone/' server.js", 'docker build -t shop:4 .']],
  ['docker-build', 4, ["sed -i 's/the shop/my shop/' server.js && docker build -t shop:4 .", 'docker images']],
  ['docker-network', 4, ['docker rm -f store; docker run --rm -v shopdata:/data alpine:3.20 cat /data/orders.txt', 'docker ps -a']],
  ['git-conflict', 1, ['git log --graph --all']],
  ['git-remote', 2, ['git fetch', 'git status']],
  ['k8s-config', 4, ["kubectl get secret api-secret -o jsonpath='{.data.DB_PASSWORD}' | base64 -d; echo", 'kubectl get pods']],
  ['k8s-yaml', 3, ['kubectl label pod hello app=hello']],
  ['k8s-write', 5, ["sed -i 's/web:1.0/web:1.1/' web.yaml", 'kubectl apply -f web.yaml', 'kubectl rollout status deploy/web']],
  ['k8s-rollout', 3, ['kubectl set image deploy/web web=shop/web:1.2', 'kubectl get pods']],
  ['tf-first', 4, ['terraform plan', 'ls']],
  ['tf-write', 6, [lastEdit('tf-write', '/home/dev/infra/main.tf') ?? 'ls', 'terraform plan && ls']],
  ['tf-variables', 6, [...ALL.find((l) => l.id === 'tf-variables').steps[5].solve.filter((a) => a.edit), 'terraform apply -auto-approve', 'terraform output bucket_name', 'ls']],
];
for (const [id, n, acts] of OTHER_WAYS) test(`${id} step ${n} accepts another correct way: ${acts.map((a) => a.edit ?? a).join(' / ').slice(0, 90)}`, () => {
  const lab = ALL.find((l) => l.id === id);
  const w = createWorld(lab);
  lab.steps.slice(0, n - 1).forEach((s) => s.solve.forEach((a) => act(w, a)));
  const { check } = lab.steps[n - 1];
  assert.ok(!check(w), 'already complete before it is attempted');
  const log = acts.map((a) => { const r = act(w, a); return `$ ${a.edit ?? a}\n${r.out}${r.err}`; });
  assert.ok(check(w), log.join('\n'));
});

test('fixing every mistake at once does not leave a lab stuck', () => {
  const lab = ALL.find((l) => l.id === 'k8s-fix');
  const w = createWorld(lab);
  act(w, lastEdit('k8s-fix', ORDERS));
  act(w, 'kubectl apply -f orders.yaml');
  act(w, 'kubectl get pods');
  lab.steps.forEach((s, i) => assert.ok(s.check(w), `step ${i + 1}`));
});

test('a restored file counts whatever the learner wrote in it', () => {
  const lab = ALL.find((l) => l.id === 'aws-s3');
  const w = createWorld(lab);
  const own = (a) => (typeof a === 'string' ? a.replace(/version 2/gi, 'my new page') : { ...a, content: a.content.replace(/version 2/gi, 'my new page') });
  lab.steps.slice(0, 3).forEach((s) => s.solve.forEach((a) => act(w, own(a))));
  assert.ok(lab.steps[2].check(w));
});

test('the docker-build step still needs a changed greeting and a cached install', () => {
  const lab = ALL.find((l) => l.id === 'docker-build');
  const w = createWorld(lab);
  lab.steps.slice(0, 3).forEach((s) => s.solve.forEach((a) => act(w, a)));
  act(w, 'docker build -t shop:4 .');
  assert.ok(!lab.steps[3].check(w));
});
