// What people really type. Each entry holds a lab, a step, and commands that differ from the solution of the site:
// [lab, step, actions, does the step count as done]. Step 0 is a whole incident.
import test from 'node:test';
import assert from 'node:assert/strict';
import { byId, createWorld, act } from '../public/js/labs/index.js';
import linux from './ways/linux-git-docker.js';
import kubernetes from './ways/kubernetes.js';
import delivery from './ways/delivery-cloud.js';
import incidents from './ways/incidents.js';

const ways = [...linux, ...kubernetes, ...delivery, ...incidents];
const plain = (a) => (Array.isArray(a) ? { edit: a[0], content: a[1], ...a[2] } : a);

for (const id of new Set(ways.map((x) => x[0]))) test(`${id}: other ways to do it`, () => {
  const lab = byId(id);
  const wrong = [];
  for (const [, n, given, want = true] of ways.filter((x) => x[0] === id)) {
    const w = createWorld(lab);
    const acts = given.map(plain);
    if (n) lab.steps.slice(0, n - 1).forEach((s) => s.solve.forEach((a) => act(w, a)));
    const log = acts.map((a) => { const r = act(w, a); return `$ ${a.edit ?? a}\n${(r.out + r.err).slice(0, 600)}`; });
    const done = n ? !!lab.steps[n - 1].check(w) : lab.goals.every((g) => g.check(w));
    if (done !== want) wrong.push(`${n ? `step ${n}` : 'incident'} is ${done ? 'done' : `not done${n ? '' : ` (${lab.goals.filter((g) => !g.check(w)).map((g) => g.text).join('; ')})`}`} after:\n${log.join('\n')}`);
  }
  assert.ok(!wrong.length, wrong.join('\n\n'));
});

test('every way names a step that exists', () => {
  for (const [id, n] of ways) assert.ok(n ? byId(id)?.steps?.[n - 1] : byId(id)?.goals, `${id} ${n}`);
});
