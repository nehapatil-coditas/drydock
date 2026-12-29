// The shop on the home page: what the visitor sees must follow the rules of a real cluster.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import { openShop, tick, crash, start, RATE, CAN } from '../public/js/shop.js';

const run = (s, seconds) => { const out = []; for (let k = 0; k < seconds * 10; k++) out.push(...tick(s, 0.1)); return out; };
const failed = (l) => l.filter((e) => e.type === 'request' && !e.ok).length;

test('a healthy shop answers everyone, also in a sale', () => {
  for (const rate of Object.keys(RATE)) { const s = openShop(); s.rate = rate; assert.equal(failed(run(s, 60)), 0, rate); assert.ok(s.ok >= RATE[rate] * 59); }
});
test('a crash costs a few requests, then the balancer notices and Kubernetes repairs it', () => {
  const s = openShop();
  run(s, 5);
  crash(s, 1);
  const l = run(s, 10);
  assert.deepEqual(l.filter((e) => e.type !== 'request').map((e) => e.type), ['noticed', 'starting', 'back']);
  assert.ok(failed(l) >= 1 && failed(l) <= 3, `${failed(l)} failed`);
  assert.equal(failed(run(s, 20)), 0);
});
test('without repair a copy stays down until somebody starts it', () => {
  const s = openShop();
  s.repair = false;
  crash(s, 0);
  run(s, 60);
  assert.equal(s.copies[0].state, 'down');
  assert.equal(failed(run(s, 20)), 0, 'on a normal day two copies are enough');
  s.rate = 'sale';
  assert.ok(failed(run(s, 20)) > 10, 'in a sale they are not');
  start(s, 0);
  run(s, 3);
  assert.equal(failed(run(s, 20)), 0);
});
test('with every copy down, every request fails', () => {
  const s = openShop();
  s.repair = false;
  [0, 1, 2].forEach((i) => crash(s, i));
  const l = run(s, 20).filter((e) => e.type === 'request');
  assert.equal(failed(l), l.length);
});
test('invariant: whatever is clicked, requests are counted once and only a running copy answers', () => {
  const step = fc.oneof(fc.record({ do: fc.constantFrom('crash', 'start'), i: fc.nat(2) }), fc.record({ do: fc.constant('rate'), v: fc.constantFrom(...Object.keys(RATE)) }), fc.record({ do: fc.constant('repair'), v: fc.boolean() }), fc.record({ do: fc.constant('wait'), n: fc.integer({ min: 1, max: 60 }) }));
  return fc.assert(fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
    const s = openShop();
    let sent = 0;
    for (const x of steps) {
      if (x.do === 'crash') crash(s, x.i); else if (x.do === 'start') start(s, x.i); else if (x.do !== 'wait') s[x.do] = x.v;
      for (let k = 0; k < (x.n ?? 1); k++) {
        for (const e of tick(s, 0.1)) if (e.type === 'request') { sent += 1; assert.equal(e.ok, e.i !== null && s.copies[e.i].state === 'up'); }
        for (const c of s.copies) { assert.ok(c.room >= 0 && c.room <= CAN); assert.ok(c.state !== 'up' || c.known); }
      }
    }
    assert.equal(s.ok + s.failed, sent);
    s.repair = true;
    run(s, 12);
    assert.ok(s.copies.every((c) => c.state === 'up'), 'with repair on, the shop always recovers');
  }), { numRuns: 300 });
});
