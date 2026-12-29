// The Terraform simulator against recordings of the real terraform, made by scripts/record-terraform.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { World } from '../public/js/sim/world.js';

const real = JSON.parse(readFileSync('tests/fixtures/terraform.json', 'utf8'));
const DIR = '/home/dev/tf';
const start = (code) => { const w = new World({ cwd: DIR, files: { [`${DIR}/main.tf`]: code } }); w.exec('terraform init'); return w; };
// Without colours the real tool draws no box, so the box of the simulator is taken away. IDs differ in every run.
// Things that Terraform creates at the same time finish in any order.
const norm = (s) => {
  const text = s.replace(/^[╷╵]$/gm, '').replace(/^│ ?/gm, '').replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g, 'ID').replace(/after \d+s/g, 'after Ns').replace(/[ \t]+$/gm, '');
  const errors = text.split(/^(?=Error: )/m).map((x) => x.trim());
  const rows = errors[0].split('\n');
  const moves = rows.filter((l) => /^terraform_data\.\S+: /.test(l)).sort();
  return [rows.filter((l) => l && !moves.includes(l)).join('\n'), moves, errors.slice(1).map((x) => x.replace(/\n+/g, '\n')).sort()];
};

for (const c of real) {
  test(`terraform: ${c.name}`, () => {
    const w = start(c.code);
    for (const r of c.runs) {
      const x = w.exec(`terraform ${r.cmd.replace(/\S*\[.*/, "'$&'")}`);
      assert.deepEqual(norm(x.out + x.err), norm(r.out), `${c.code}\n$ terraform ${r.cmd}\n${x.out}${x.err}\n--- real\n${r.out}`);
      assert.equal(x.code, r.code, r.cmd);
    }
  });
}
