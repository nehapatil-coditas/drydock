// The clickable diagrams and the sandbox faults, checked against every world the site can show.
import test from 'node:test';
import assert from 'node:assert/strict';
import { ALL, BREAKS, byId, createWorld, act } from '../public/js/labs/index.js';
import { drawView, viewsFor } from '../public/js/viz.js';
import { tryService } from '../public/js/sim/k8s.js';

const undo = (s) => s.replace(/&(amp|lt|gt|quot|#39);/g, (_, e) => ({ amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'" }[e]));
const draw = (id, w) => { const el = { innerHTML: '', querySelectorAll: () => [] }; drawView(id, w, el); return el.innerHTML; };
const solved = (lab) => { const w = createWorld(lab); for (const a of lab.solve ?? lab.steps.flatMap((s) => s.solve)) act(w, a); return w; };

test('every command a diagram offers works in the world that shows it', () => {
  let n = 0;
  for (const lab of ALL) for (const make of [createWorld, solved]) for (const view of viewsFor(lab)) {
    const cmds = new Set([...draw(view, make(lab)).matchAll(/data-cmd="([^"]*)"/g)].map((m) => undo(m[1])));
    for (const c of cmds) { const w = make(lab); w.nest = null; w.pending = null; const r = w.exec(c); n++; assert.ok((r.code === 0 || (r.code === 3 && c.startsWith("systemctl status")) || /state lock/.test(r.err)) && !/undefined/.test(r.out), `${lab.id}, ${view}: ${c}\n${r.err}`); }
  }
  assert.ok(n > 200, `only ${n} commands were offered`);
});
for (const [i, b] of BREAKS.entries()) {
  test(`sandbox fault ${i} breaks something, replays the same, and its fix works`, () => {
    const w = createWorld(byId('sandbox'));
    w.exec(`drydock-break ${i}`);
    assert.equal(b.check(w), false, 'is broken');
    const again = createWorld(byId('sandbox'));
    again.exec(`drydock-break ${i}`);
    assert.equal(JSON.stringify(again.fs.nodes), JSON.stringify(w.fs.nodes));
    for (const c of b.fix) { const r = w.exec(c); assert.equal(r.code, 0, `${c}: ${r.err}`); }
    assert.equal(b.check(w), true, 'is fixed');
    for (const j of BREAKS.keys()) { w.exec(`drydock-break ${j}`); assert.equal(BREAKS[j].check(w), false, `fault ${j} after fault ${i}`); }
  });
}
test('a running service ignores configuration edits until it restarts', () => {
  const w = createWorld(byId('sandbox'));
  w.exec("sudo sed -i 's/listen 80/listen 8090/' /etc/nginx/nginx.conf");
  assert.equal(w.exec('curl -s http://localhost').code, 0);
  assert.notEqual(w.exec('curl -s http://localhost:8090').code, 0);
  w.exec('sudo systemctl restart nginx');
  assert.notEqual(w.exec('curl -s http://localhost').code, 0);
  assert.equal(w.exec('curl -s http://localhost:8090').code, 0);
});
test('test traffic agrees with the endpoints and changes nothing', () => {
  const w = createWorld(byId('sandbox'));
  w.exec('drydock-break 4');
  const svc = () => Object.values(w.k8s.objs).find((o) => o.kind === 'Service' && o.metadata.name === 'shop');
  const before = JSON.stringify(w.k8s);
  assert.ok(tryService(w, svc()).every((r) => !r.ok && r.pod === null));
  assert.equal(JSON.stringify(w.k8s), before);
  for (const c of BREAKS[4].fix) w.exec(c);
  assert.equal(new Set(tryService(w, svc()).filter((r) => r.ok).map((r) => r.pod)).size, 3);
});
