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
