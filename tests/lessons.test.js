// Every example in a lesson really runs, and really shows what its note says.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { TRACKS } from '../public/js/labs/index.js';
import { WORDS } from '../public/js/learn/words.js';
import { LESSONS, PATH, lessonFor, lessonWorld } from '../public/js/learn/index.js';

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
test('every word in the word list leads to a lesson', () => {
  for (const [word, , id] of WORDS) assert.ok(lessonFor(id), word);
  assert.equal(new Set(WORDS.map((x) => x[0])).size, WORDS.length);
});
test('lesson text has no em dashes', () => { for (const f of readdirSync('public/js/learn')) assert.ok(!readFileSync(`public/js/learn/${f}`, 'utf8').includes('\u2014'), f); });
