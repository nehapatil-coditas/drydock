// The AWS command line: its answers, --query, --filters and --output.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as fc from 'fast-check';
import { AWS_WORDS } from '../public/js/sim/aws.js';
import { AWS } from '../public/js/sim/real.js';
import { compile, search } from '../public/js/sim/jmespath.js';
import { FORMATS, format } from '../public/js/sim/awsout.js';
import { LESSONS, lessonWorld } from '../public/js/learn/index.js';

const lesson = (id) => lessonWorld(LESSONS.find((l) => l.id === id));
const json = (w, cmd) => { const r = w.exec(cmd); assert.equal(r.code, 0, `${cmd}\n${r.err}`); return JSON.parse(r.out); };

const { data, cases } = JSON.parse(readFileSync(new URL('./fixtures/aws-cli.json', import.meta.url), 'utf8'));
test(`${cases.length} answers are printed exactly like the real AWS CLI prints them`, () => {
  for (const [query, output, want, code] of cases) {
    let got;
    try { got = [format(output, 'DescribeInstances', query ? compile(query)(data) : data), 0]; } catch (e) { got = e.when === 'parse' ? [`\nBad value for --query ${query}: ${e.message}`, 252] : [`\n${e.message}`, 255]; }
    assert.deepEqual(got, [want, code], `${query} ${output}`);
  }
});

test('answers have the names and the nesting of the real tool', () => {
  const w = lesson('aws-ec2');
  const i = json(w, 'aws ec2 describe-instances').Reservations[0].Instances[0];
  assert.deepEqual(i.State, { Code: 16, Name: 'running' });
  assert.deepEqual(i.Tags, [{ Key: 'Name', Value: 'hello' }]);
  assert.deepEqual(i.SecurityGroups, [{ GroupId: 'sg-0ab1', GroupName: 'my-web' }]);
  const made = json(w, 'aws ec2 run-instances --image-id ami-0f1e2d3c --instance-type t3.micro --count 2').Instances;
  assert.deepEqual(made.map((x) => [x.State.Name, x.PublicIpAddress]), [['pending', undefined], ['pending', undefined]]);
  assert.equal(json(w, `aws ec2 describe-instances --instance-ids ${made[0].InstanceId} ${made[1].InstanceId}`).Reservations.length, 1, 'started together, so one reservation');
  assert.deepEqual(json(w, 'aws ec2 terminate-instances --instance-ids i-0ab1').TerminatingInstances[0].CurrentState, { Code: 32, Name: 'shutting-down' });
  const gone = json(w, 'aws ec2 describe-instances --instance-ids i-0ab1').Reservations[0].Instances[0];
  assert.deepEqual([gone.State.Name, gone.PublicIpAddress, gone.SubnetId], ['terminated', undefined, undefined]);
  const s = lesson('aws-s3');
  for (const c of ['aws s3 mb s3://b-1', 'aws s3api put-bucket-versioning --bucket b-1 --versioning-configuration Status=Enabled', 'aws s3 cp winter.txt s3://b-1', 'aws s3 rm s3://b-1/winter.txt']) assert.equal(s.exec(c).code, 0, c);
  const v = json(s, 'aws s3api list-object-versions --bucket b-1');
  assert.deepEqual([v.Versions[0].IsLatest, v.DeleteMarkers[0].IsLatest, v.DeleteMarkers[0].Key], [false, true, 'winter.txt']);
  s.exec('aws s3api put-public-access-block --bucket b-1 --public-access-block-configuration BlockPublicPolicy=false');
  s.exec(`aws s3api put-bucket-policy --bucket b-1 --policy '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Principal":"*","Action":"s3:GetObject","Resource":"arn:aws:s3:::b-1/*"}]}'`);
  assert.equal(JSON.parse(json(s, 'aws s3api get-bucket-policy --bucket b-1').Policy).Statement[0].Effect, 'Allow', 'the policy is a text inside the JSON');
});

test('filters find what they name, and wrong ones fail like the real tool', () => {
  const w = lesson('aws-vpc');
  const ids = (f, extra = '') => json(w, `aws ec2 describe-subnets --filters ${f} ${extra}`).Subnets.map((x) => x.SubnetId);
  assert.deepEqual(ids('Name=tag:Name,Values=public'), ['subnet-0a11']);
  assert.deepEqual(ids('Name=tag:Name,Values=p*'), ['subnet-0a11', 'subnet-0b22']);
  assert.deepEqual(ids('Name=vpc-id,Values=vpc-0c4a Name=cidr-block,Values=10.0.2.0/24,10.9.9.0/24'), ['subnet-0b22']);
  assert.deepEqual(ids(`'[{"Name":"tag:Name","Values":["private"]}]'`), ['subnet-0b22']);
  assert.deepEqual(json(w, 'aws ec2 describe-security-groups --filters Name=ip-permission.from-port,Values=5432 --query SecurityGroups[].GroupId'), ['sg-0db5']);
  for (const [f, want, code] of [['Name=nope,Values=x', "The filter 'nope' is invalid", 254], ['nope', "Expected: '=', received: 'EOF' for input:\n nope\n    ^", 252], ['Name=a,Values=b Nme=x', 'Unknown parameter in Filters[1]: "Nme", must be one of: Name, Values', 252], ["'[{'", 'Invalid JSON', 252], ['Name=ipv6-native,Values=true', 'simulator: the filter ipv6-native is real', 252]]) { const r = w.exec(`aws ec2 describe-subnets --filters ${f}`); assert.equal(r.code, code, r.err); assert.ok(r.err.includes(want), r.err); }
});

test('the group explains itself, and CloudWatch knows its CPU', () => {
  const w = lesson('aws-scale');
  const cpu = (more = '--statistics Average') => `aws cloudwatch get-metric-statistics --namespace AWS/EC2 --metric-name CPUUtilization --dimensions Name=AutoScalingGroupName,Value=web --period 60 --start-time 2027-01-04T08:58:00Z --end-time 2027-01-04T12:00:00Z ${more}`;
  assert.equal(json(w, cpu()).Datapoints.at(-1).Average, 45);
  w.exec('aws autoscaling set-desired-capacity --auto-scaling-group-name web --desired-capacity 3');
  assert.match(json(w, 'aws autoscaling describe-scaling-activities').Activities[0].Cause, /user request explicitly set group desired capacity changing the desired capacity from 2 to 3\./);
  assert.equal(json(w, cpu()).Datapoints.at(-1).Average, 30);
  assert.match(w.exec(cpu('')).err, /At least one of the parameters Statistics/);
  assert.match(w.exec(cpu().replace('08:58:00Z', 'x')).err, /Invalid type for parameter StartTime/);
  assert.deepEqual(json(w, cpu().replace('Value=web', 'Value=nope')).Datapoints, []);
  assert.deepEqual(json(w, 'aws autoscaling describe-policies').ScalingPolicies, []);
});

test('another region is empty, and an empty answer stays JSON', () => {
  const w = lesson('aws-vpc');
  assert.deepEqual(json(w, 'aws ec2 describe-instances --region us-east-1'), { Reservations: [] });
  assert.equal(w.exec('aws ec2 describe-instances --region us-east-1 --query "Reservations[0]"').out, 'null\n');
  assert.equal(w.exec('aws ec2 describe-instances --region us-east-1 --query "Reservations[0]" --output text').out, 'None\n');
  assert.ok(json(w, 'aws ec2 describe-instances').Reservations.length, 'and nothing is lost here');
});

test('every list command prints JSON, and every format prints it without a mistake', () => {
  const w = lesson('aws-scale');
  for (const [s, l] of Object.entries(AWS_WORDS)) for (const c of l) {
    if (s !== 's3') assert.ok(AWS.ops[s].split(' ').includes(c) || (s === 'logs' && c === 'tail'), `${s} ${c} exists in the real tool`);
    if (!/^(describe|list|get)-/.test(c)) continue;
    const r = w.exec(`aws ${s} ${c}`);
    if (r.code) continue;
    JSON.parse(r.out);
    for (const f of FORMATS) { const x = w.exec(`aws ${s} ${c} --output ${f}`); assert.equal(x.code, 0, `${s} ${c} ${f}\n${x.err}`); assert.doesNotMatch(x.out, /undefined|\[object|NaN/); }
  }
});

// ---- properties

const value = fc.letrec((tie) => ({ v: fc.oneof({ depthSize: 'small' }, fc.string(), fc.integer(), fc.boolean(), fc.constant(null), fc.array(tie('v'), { maxLength: 4 }), fc.dictionary(fc.constantFrom('a', 'b', 'Name', 'Tags'), tie('v'))) })).v;
const PLAIN = { noNullPrototype: true };
const word = fc.constantFrom('a', 'b', 'Name', 'Tags', '.', '[', ']', '[]', '[*]', '[?', '==', "'x'", '`1`', '&&', '||', '!', '|', '@', '&', '(', ')', '{', '}', ':', ',', '*', '0', '-1', 'length(', 'sort_by(', 'join(', '"a"', '<', ' ');
test('property: any query either works or fails with a message', () => fc.assert(fc.property(fc.array(word, { maxLength: 12 }), value, (parts, x) => {
  try { const r = search(parts.join(''), x); assert.notEqual(r, undefined); } catch (e) { assert.ok(e.when, `${parts.join('')}\n${e.stack}`); }
}), { numRuns: 4000 }));
test('property: JSON output can be read back, and no format fails on an ordinary answer', () => fc.assert(fc.property(fc.array(fc.record({ Id: fc.string(), Size: fc.integer(), Tags: fc.array(fc.record({ Key: fc.string(), Value: fc.string() }, PLAIN), { maxLength: 3 }) }, PLAIN), { maxLength: 4 }), (Things) => {
  assert.deepEqual(JSON.parse(format('json', 'T', { Things })), { Things });
  for (const f of FORMATS) assert.equal(typeof format(f, 'T', { Things }), 'string');
}), { numRuns: 300 }));
test('property: a filter and the same condition in a query find the same servers', () => {
  const w = lesson('aws-scale');
  const all = json(w, 'aws ec2 describe-instances --query Reservations[].Instances[]');
  const names = { 'instance-id': 'InstanceId', 'subnet-id': 'SubnetId', 'instance-state-name': 'State.Name', 'instance-type': 'InstanceType' };
  return fc.assert(fc.property(fc.constantFrom(...Object.keys(names)), fc.nat(5), fc.boolean(), (name, n, hit) => {
    const v = hit ? String(search(names[name], all[n % all.length])) : 'nope';
    const a = json(w, `aws ec2 describe-instances --filters Name=${name},Values=${v} --query Reservations[].Instances[].InstanceId`);
    const b = json(w, `aws ec2 describe-instances --query "Reservations[].Instances[?${names[name]}=='${v}'][].InstanceId"`);
    assert.deepEqual(a, b);
  }), { numRuns: 60 });
});
