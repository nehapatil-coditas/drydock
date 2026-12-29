// The kubectl simulator against recordings of the real kubectl, made by scripts/record-kubectl.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { World } from '../public/js/sim/world.js';
import { newCluster } from '../public/js/sim/k8s.js';
import { parseDocs } from '../public/js/sim/manifest.js';
import { cases } from './mistakes.js';

const real = JSON.parse(readFileSync('tests/fixtures/kubectl.json', 'utf8'));
const world = (text) => new World({ cwd: '/home/dev', k8s: newCluster(), files: text == null ? {} : { '/home/dev/x.yaml': text } });
const trim = (s) => s.replace(/[ \t]+$/gm, '').trim();

test('253 mistakes in a YAML file give the same message', () => {
  const other = [];
  for (const c of cases) { const e = parseDocs(c.text).find((d) => d.yaml)?.yaml ?? ''; if (e !== real.mistakes[c.id]) other.push([c.id, e, real.mistakes[c.id]]); }
  assert.deepEqual(other, []);
  assert.equal(cases.length, 253);
});
for (const r of real.yaml) test(`file: ${r.name}`, () => {
  const x = world(r.text).exec('kubectl apply --dry-run=client -f x.yaml');
  assert.equal(trim(x.out + x.err), trim(r.out + r.err));
  assert.equal(x.code, r.code);
});
for (const r of real.gen) test(`$ kubectl ${r.cmd}`, () => {
  const x = world().exec(`kubectl ${r.cmd}`);
  assert.equal(trim(x.out + x.err), trim(r.out + r.err));
  assert.equal(x.code, r.code);
});
// One after the other in the same cluster. Left out: answers that the fake server worded in its own way.
test('apply, create and delete say the same', () => {
  const w = world('');
  for (const r of real.live.filter((x) => !/name: (bad|one|three)\n/.test(x.text ?? '') && !/<unknown>/.test(x.out) && x.cmd !== 'create deployment web --image=nginx' && x.cmd !== 'delete deployment web' && x.cmd !== 'describe pod nope' && !/job\/nope/.test(x.cmd))) {
    if (r.text) w.fs.write('/home/dev/x.yaml', r.text);
    const x = w.exec(`kubectl ${r.cmd}`);
    assert.equal(trim(x.out + x.err), trim(r.out + r.err), `kubectl ${r.cmd}`);
    assert.equal(x.code, r.code, r.cmd);
  }
});
