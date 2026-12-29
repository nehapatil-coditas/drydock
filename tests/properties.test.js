// Property-based tests. fast-check prints the seed and the shrunk counterexample when a property fails.
import { AWS_WORDS } from '../public/js/sim/aws.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import { parse, quote, splitArgs, ShellError } from '../public/js/sim/shell.js';
import { World } from '../public/js/sim/world.js';
import { newCluster } from '../public/js/sim/k8s.js';
import { merge3, hunks } from '../public/js/sim/git.js';
import { fmtHcl } from '../public/js/sim/terraform.js';
import { serialize, deserialize, VERSION } from '../public/js/progress.js';
import { ALL } from '../public/js/labs/index.js';
import { LESSONS } from '../public/js/learn/index.js';

const known = ALL.map((l) => l.id);
const taught = LESSONS.map((l) => l.id);
const line = fc.stringMatching(/^[a-z ]{0,8}$/);
const text = fc.array(line, { maxLength: 12 }).map((l) => l.map((x) => x + '\n').join(''));
const arg = fc.oneof(fc.string({ maxLength: 20 }), fc.constantFrom("it's", '$HOME', 'a b', '', '*', '"x"', '\\', 'a\nb', '#c'));
const shellish = fc.array(fc.constantFrom('echo', 'ls', '|', '&&', '||', ';', '>', '<', '<<', "'", '"', '$(', ')', '${', '}', '\\', '\n', ' ', 'EOF', '*', '2>&1', 'x', '/tmp/f'), { maxLength: 25 }).map((a) => a.join(' '));
const action = fc.oneof(fc.string({ maxLength: 60 }), fc.record({ edit: fc.constantFrom('/home/dev/a.yml', '/etc/x'), content: fc.string({ maxLength: 80 }) }));
const progress = fc.record({
  version: fc.constant(VERSION),
  labs: fc.dictionary(fc.constantFrom(...known), fc.record({ step: fc.nat(50), hints: fc.nat(100), done: fc.nat(), started: fc.nat() }), { maxKeys: 10 }),
  sessions: fc.dictionary(fc.constantFrom(...known, 'sandbox'), fc.array(action, { maxLength: 8 }), { maxKeys: 5 }),
  lessons: fc.dictionary(fc.constantFrom(...taught), fc.integer({ min: 1, max: 8.64e15 }), { maxKeys: 10 }),
});
const plain = (o) => JSON.parse(JSON.stringify(o));

test('round trip: quoting arguments and splitting them again returns the same arguments', () => {
  return fc.assert(fc.property(fc.array(arg, { minLength: 1, maxLength: 6 }), (a) => { assert.deepEqual(splitArgs(quote(a)), a); }));
});
test('round trip: exported progress imports unchanged', () => {
  return fc.assert(fc.property(progress, (p) => { assert.deepEqual(plain(deserialize(serialize(p), known, taught)), plain(p)); }));
});
test('progress saved before there were lessons still loads', () => {
  const old = { version: VERSION, labs: { [known[0]]: { step: 5, hints: 1, done: 9, started: 8 } }, sessions: {} };
  assert.deepEqual(plain(deserialize(JSON.stringify(old), known, taught)), { ...old, lessons: {} });
});
test('invariant: importing arbitrary JSON never yields unknown labs or throws', () => {
  return fc.assert(fc.property(fc.oneof(fc.jsonValue(), fc.record({ version: fc.constant(VERSION), labs: fc.jsonValue(), sessions: fc.jsonValue(), lessons: fc.jsonValue() })), (j) => {
    const d = deserialize(JSON.stringify(j), known, taught);
    if (d) for (const id of Object.keys(d.lessons)) assert.ok(taught.includes(id));
    if (d) for (const id of Object.keys(d.labs)) assert.ok(known.includes(id));
  }));
});
test('invariant: the parser either returns a command list or a ShellError', () => {
  return fc.assert(fc.property(shellish, (s) => { try { assert.ok(Array.isArray(parse(s))); } catch (e) { assert.ok(e instanceof ShellError, e.stack); } }), { numRuns: 500 });
});
test('invariant: no typed line crashes the simulator', () => {
  const w = new World({ k8s: newCluster() });
  const cmds = fc.tuple(fc.constantFrom('git', 'docker', 'docker compose', 'kubectl', 'terraform', 'gh', 'promtool', 'sed', 'awk', 'find', 'grep', 'tar', 'systemctl', 'curl', 'npm', 'aws'), fc.array(fc.constantFrom('get', 'run', '-n', '--', '-', 'pods', 'state', 'list', 'network', 'rm', 'logs', 'x', '--all', '-f', 'deploy/x', '/', '.', 'exec', 'set', 'image', 'create', 'secret', 'init', 'commit', '-m', 'view', 'query', 'instant', 'volume', 'inspect', 'rollout', 'undo', 'taint', 'nodes'), { maxLength: 5 })).map(([c, a]) => [c, ...a].join(' '));
  return fc.assert(fc.property(fc.oneof(cmds, shellish), (s) => { const r = w.exec(s); assert.equal(typeof r.out, 'string'); assert.equal(typeof r.code, 'number'); }), { numRuns: 3000 });
});
test('every subcommand answers sensibly when its arguments are missing', () => {
  const w = new World({ k8s: newCluster() });
  for (const [tool, subs] of Object.entries({
    kubectl: 'get describe logs apply create delete scale rollout set expose exec run edit patch label cordon uncordon drain taint top port-forward autoscale config explain',
    docker: 'build exec history images inspect logs network ps pull push restart rm rmi run start stats stop system tag volume',
    'docker compose': 'up down ps logs exec build restart config', systemctl: 'start stop restart status enable disable reload',
    git: 'clone stash', gh: 'run pr secret', terraform: 'init plan apply state import force-unlock', promtool: 'check query test',
  })) for (const s of subs.split(' ')) for (const x of ['', ' x', ' x y', ' /', ' x /', ' x y /', ' --all']) { const r = w.exec(`${tool} ${s}${x}`); assert.doesNotMatch(r.out + r.err, /\bundefined\b|\[object|NaN/, `${tool} ${s}${x}`); w.pending = null; w.nest = null; }
});
test('invariant: no AWS command line crashes the simulator', () => {
  const w = new World();
  const commands = Object.entries(AWS_WORDS).flatMap(([s, l]) => l.map((c) => `${s} ${c}`));
  const word = fc.constantFrom('--bucket', '--key', '--body', '--name', '--user-name', '--policy-document', '--policy-arn', '--group-id', '--cidr', '--port', '--protocol', '--instance-ids', '--function-name', '--payload', '--target-group-arn', '--profile', '--region', '--recursive', 'x', '', '-1', '0.0.0.0/0', '10.0.0.0/33', 's3://a/b', 's3://', '.', '{}', '[1]', '{"Statement":1}', 'null', 'file://x', 'tcp', '99999', '__proto__', 'constructor');
  return fc.assert(fc.property(fc.constantFrom(...commands), fc.array(word, { maxLength: 7 }), (c, a) => {
    const r = w.exec(`aws ${c} ${quote(a)}`);
    assert.equal(typeof r.code, 'number');
    assert.doesNotMatch(r.out + r.err, /\bundefined\b|\[object|NaN/, `${c} ${a}`);
  }), { numRuns: 3000 });
});
test('every AWS command explains itself when its arguments are missing or wrong', () => {
  const w = new World();
  for (const [s, l] of Object.entries(AWS_WORDS)) for (const c of l) for (const x of ['', ' help', ' x', ' x y', ' --nope 1', ' --bucket nope --key k', ' --user-name nope', ' --instance-ids i-0']) { const r = w.exec(`aws ${s} ${c}${x}`); assert.doesNotMatch(r.out + r.err, /\bundefined\b|\[object|NaN|internal/i, `aws ${s} ${c}${x}`); }
});
test('idempotence: applying the same bucket policy twice changes nothing more', () => {
  const statement = fc.record({ Effect: fc.constantFrom('Allow', 'Deny'), Principal: fc.constant('*'), Action: fc.constantFrom('s3:GetObject', 's3:*'), Resource: fc.constant('arn:aws:s3:::drydock-test-1/*') });
  return fc.assert(fc.property(fc.array(statement, { minLength: 1, maxLength: 3 }), (Statement) => {
    const w = new World();
    w.exec('aws s3 mb s3://drydock-test-1');
    w.exec('aws s3api put-public-access-block --bucket drydock-test-1 --public-access-block-configuration BlockPublicAcls=false,IgnorePublicAcls=false,BlockPublicPolicy=false,RestrictPublicBuckets=false');
    const put = () => { const r = w.exec(`aws s3api put-bucket-policy --bucket drydock-test-1 --policy ${quote([JSON.stringify({ Version: '2012-10-17', Statement })])}`); assert.equal(r.code, 0, r.err); return JSON.stringify(w.cloud); };
    assert.equal(put(), put());
  }), { numRuns: 40 });
});
test('invariant: applying the hunks of a diff to the old text gives the new text', () => {
  return fc.assert(fc.property(fc.array(line, { maxLength: 12 }), fc.array(line, { maxLength: 12 }), (a, b) => { const out = [...a]; for (const h of hunks(a, b).reverse()) out.splice(h.s, h.e - h.s, ...h.lines); assert.deepEqual(out, b); }));
});
test('invariant: a merge where only one side changed takes that side', () => {
  return fc.assert(fc.property(text, text, (base, b) => { assert.deepEqual(merge3(base, base, b), { text: b, conflict: false }); assert.deepEqual(merge3(base, b, base), { text: b, conflict: false }); }));
});
test('invariant: a Deployment converges on the replica count that was asked for', () => {
  return fc.assert(fc.property(fc.array(fc.integer({ min: 0, max: 8 }), { minLength: 1, maxLength: 6 }), (ns) => {
    const w = new World({ k8s: newCluster() });
    w.exec('kubectl create deployment web --image=nginx:1.27');
    for (const n of ns) { w.exec(`kubectl scale deploy/web --replicas=${n}`); assert.equal(w.k8s.pods.filter((p) => p.ready).length, n); }
  }), { numRuns: 60 });
});
test('idempotence: formatting Terraform twice changes nothing more', () => {
  const src = fc.array(fc.constantFrom('resource "a" "b" {', '}', 'x = 1', 'longer = "y"', 'tags = {', '', '# note', 'l = [', ']'), { maxLength: 15 }).map((l) => l.join('\n'));
  return fc.assert(fc.property(src, (s) => { const once = fmtHcl(s); assert.equal(fmtHcl(once), once); }));
});
