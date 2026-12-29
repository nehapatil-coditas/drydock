import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { SCENES, frames, linksOf, placesOf, sceneOf } from '../public/js/how/scenes.js';
import { ARCHITECTURES } from '../public/js/how/architectures.js';
import { ART, drawing } from '../public/js/how/art.js';
import { ALL, TRACKS } from '../public/js/labs/index.js';
import { lessonFor } from '../public/js/learn/index.js';

// Every way to combine the choices of a scene.
const every = (scene) => scene.choices.reduce((all, c) => all.flatMap((x) => c.options.map(([v]) => ({ ...x, [c.id]: v }))), [{}]);
const KNOWN = ['', 'work', 'ok', 'bad', 'off'];

for (const s of [...SCENES, ...ARCHITECTURES]) {
  test(`${SCENES.includes(s) ? 'simulation' : 'architecture'} ${s.id}: every combination of choices ends in a described state`, () => {
    const ends = new Set();
    const answers = new Set();
    for (const choice of every(s)) {
      const at = JSON.stringify(choice);
      const places = placesOf(s, choice);
      const cells = Object.values(places).map(([, c, r]) => `${c},${r}`);
      assert.equal(new Set(cells).size, cells.length, 'two places in one cell');
      for (const l of linksOf(s, choice)) for (const id of l) assert.ok(places[id], id);
      const list = frames(s, choice);
      assert.ok(list.length >= 3, `${at} is too short`);
      list.forEach((f, i) => {
        assert.ok(f.say.length > 20, at);
        assert.equal(Boolean(f.end), i === list.length - 1, `${at} step ${i + 1}: only the last step ends the story`);
        for (const [from, to, what] of f.go) assert.ok(places[from] && places[to] && what, `${at} step ${i + 1}: ${from} to ${to}`);
        assert.deepEqual(Object.keys(f.places).sort(), Object.keys(places).sort(), `${at} step ${i + 1}`);
        for (const [id, place] of Object.entries(f.places)) {
          const kind = places[id][3];
          assert.ok(kind === 'layer' || ART[kind], `${id} has a drawing`);
          if (kind !== 'layer') assert.doesNotMatch(drawing(kind, place, f.places), /undefined|NaN|\[object|style=/, `${at} step ${i + 1}: ${id}`);
        }
        for (const [status, text] of Object.values(f.places)) assert.ok(KNOWN.includes(status) && typeof text === 'string', `${at} step ${i + 1}`);
        assert.doesNotMatch(f.say + (f.cmd ?? '') + JSON.stringify(f.places), /undefined|NaN|\[object|\u2014/, at);
      });
      ends.add(list.at(-1).say);
      // The answer that counts as right is the only one that the story proves.
      const story = JSON.stringify(list);
      const right = s.guess.right(choice);
      s.guess.a.forEach(([answer, proof], i) => assert.equal(proof.test(story), i === right, `${at}: ${answer}`));
      answers.add(right);
    }
    assert.ok(ends.size >= 3 && answers.size >= 3, 'choices must change the outcome');
  });
}
test('every topic has a simulation, and each one leads to lessons that exist', () => {
  for (const t of TRACKS) assert.ok(SCENES.some((s) => s.track === t.id), t.id);
  for (const s of SCENES) for (const l of s.lessons) assert.ok(lessonFor(l), `${s.id}: ${l}`);
  for (const s of SCENES) assert.equal(sceneOf(s.lessons[0]), s, `${s.lessons[0]} links back to ${s.id}`);
});
test('every architecture explains its pieces and leads to labs and lessons', () => {
  const ids = ARCHITECTURES.map((a) => a.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const a of ARCHITECTURES) {
    const names = new Set(every(a).flatMap((c) => Object.keys(placesOf(a, c))));
    assert.ok(Object.keys(a.pieces).length >= 3 && a.yes.length && a.no.length, a.id);
    for (const [k, piece] of Object.entries(a.pieces)) {
      assert.ok(names.has(k), `${a.id}: ${k}`);
      assert.ok(piece.length === 5 && piece.every((x) => typeof x === 'string' && x), `${a.id}: ${k}`);
      assert.ok(lessonFor(piece[4]), `${a.id}: ${piece[4]}`);
    }
    for (const l of a.lessons) assert.ok(ALL.some((x) => x.id === l) && lessonFor(l), `${a.id}: ${l}`);
  }
});
test('simulation and AWS texts have no em dashes', () => {
  for (const f of [...readdirSync('public/js/how').map((x) => `how/${x}`), 'labs/aws.js', 'sim/aws.js', 'sim/lambda.js']) assert.ok(!readFileSync(`public/js/${f}`, 'utf8').includes('\u2014'), f);
});
