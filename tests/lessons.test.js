// Every example in a lesson really runs, and really shows what its note says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { TRACKS } from '../public/js/labs/index.js';
import { WORDS } from '../public/js/learn/words.js';
import { KIT } from '../public/js/learn/kit.js';
import { ART } from '../public/js/how/art.js';
import { sceneFor } from '../public/js/how/scenes.js';
import { LESSONS, PATH, START, lessonFor, lessonWorld } from '../public/js/learn/index.js';

test('every lab has a lesson, and the path contains both once', () => {
  for (const l of TRACKS.flatMap((t) => t.labs)) assert.ok(lessonFor(l.id), l.id);
  assert.equal(new Set(LESSONS.map((l) => l.id)).size, LESSONS.length);
  const keys = PATH.map((p) => p.kind + p.id);
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(PATH.filter((p) => p.kind === 'learn').length, LESSONS.length);
});
for (const l of LESSONS) {
  test(`lesson ${l.id}`, () => {
    const w = lessonWorld(l);
    for (const x of l.parts.flatMap((p) => p.tries ?? [])) {
      const r = w.exec(x.cmd);
      const all = r.out + r.err;
      assert.equal(r.code !== 0, x.fails, `${x.cmd}\n${all}`);
      if (x.want) assert.match(all, x.want, x.cmd);
      else assert.equal(all.trim(), '', `${x.cmd} was expected to be silent`);
    }
    for (const q of l.quiz) assert.ok(q.a[q.right] && q.a.length > 1 && q.why, q.q);
    assert.ok(l.goal && l.slip && l.quiz.length >= 2 && l.parts.length >= 3);
  });
}
// Command names in a line: the program, its subcommand where there is one, and for aws the service and the action.
const TWO = new Set(['git', 'docker', 'kubectl', 'terraform', 'systemctl', 'gh', 'promtool', 'npm']);
function names(line) {
  const out = new Set();
  const bare = line.replace(/'[^']*'(?!\s*\|)/g, (q) => (/^'\{print/.test(q) ? '' : 'Q'));
  for (const [, tool, rest] of bare.matchAll(/(?:^|[|;&]\s*|\$\()\s*(?:sudo )?([a-z][\w.-]*)((?: +[^\s|;&()]+)*)/g)) {
    const a = rest.trim().split(/ +/);
    out.add(tool === 'aws' ? `aws ${a[0]} ${a[1]}` : TWO.has(tool) ? `${tool} ${a[0] === 'compose' ? `compose ${a[1]}` : a[0]}` : tool);
  }
  return out;
}
const HELPERS = new Set(['head', 'awk', 'grep', 'sed', 'curl', 'cat', 'ls', 'uniq', 'sort', 'cp']); // taught in the Linux lessons
test('no lab needs a command that its lesson does not explain', () => {
  const run = new Set(START.flatMap((l) => l.parts.flatMap((p) => p.tries ?? [])).flatMap((x) => [...names(x.cmd)]));
  const missing = [];
  for (const lab of TRACKS.flatMap((t) => t.labs)) {
    const listed = new Set((KIT[lab.id] ?? []).flatMap(([c]) => [...names(c)]));
    for (const p of lessonFor(lab.id).parts) for (const x of p.tries ?? []) for (const n of names(x.cmd)) run.add(n);
    for (const line of lab.steps.flatMap((s) => s.solve)) {
      if (typeof line !== 'string') { if (!listed.has('edit')) missing.push(`${lab.id}: edit`); continue; }
      for (const n of names(line)) {
        if (!listed.has(n) && !HELPERS.has(n)) missing.push(`${lab.id}: ${n} is not in the list`);
        // In AWS everything is new, so each command must also have been run in a lesson.
        if (n.startsWith('aws ') && !run.has(n)) missing.push(`${lab.id}: ${n} has no example`);
      }
    }
  }
  assert.deepEqual(missing, []);
});
test('every word in the word list leads to a lesson', () => {
  for (const [word, , id] of WORDS) assert.ok(lessonFor(id), word);
  assert.equal(new Set(WORDS.map((x) => x[0])).size, WORDS.length);
});
test('every step of a journey has a drawing and a simulation', () => {
  const steps = LESSONS.flatMap((l) => l.parts.flatMap((p) => p.journey ?? []));
  assert.equal(steps.length, 5);
  for (const [name, , kind, , , sim] of steps) { assert.ok(ART[kind], name); assert.ok(sceneFor(sim), name); }
});
test('no lesson leaves half the page empty', () => { for (const l of LESSONS) assert.ok(l.view || l.parts.some((p) => p.journey), l.id); });
test('lesson text has no em dashes', () => { for (const f of readdirSync('public/js/learn')) assert.ok(!readFileSync(`public/js/learn/${f}`, 'utf8').includes('\u2014'), f); });
