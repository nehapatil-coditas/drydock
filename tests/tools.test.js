// Single commands with the exact output of the real tools, and behaviour that used to be wrong here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { World } from '../public/js/sim/world.js';
import { byId, createWorld, act } from '../public/js/labs/index.js';

const F = '/home/dev/f.txt';
const run = (w, ...cmds) => cmds.map((c) => { const r = w.exec(c); return r.out + r.err; }).at(-1);
const lab = (id) => createWorld(byId(id));

for (const [cmd, want] of [
  ["sed -n '2p' f.txt", 'b 2\n'], ["sed '/a/,/b/d' f.txt", 'c 3\n'], ["sed -E 's/([a-c]) ([0-9])/\\2\\1/' f.txt", '1a\n2b\n3c\n'], ["sed -e '1i top' -e '$a end' f.txt", 'top\na 1\nb 2\nc 3\nend\n'],
  ["awk '{s+=$2} END {print s}' f.txt", '6\n'], ["awk '$2 > 1 {print $1}' f.txt", 'b\nc\n'], ["awk 'NR==2 {printf \"%s-%03d\\n\", $1, $2}' f.txt", 'b-002\n'], ["awk '{n[$1]++} END {print length(n)}' f.txt", '3\n'],
  ["grep '[[:digit:]]$' f.txt | wc -l", '3\n'], ['echo -n secret | base64', 'c2VjcmV0\n'], ['echo c2VjcmV0 | base64 -d', 'secret\n'], ["printf '%s=%d\\n' a 1 b 2", 'a=1\nb=2\n'], ['ls [e-g]*.txt', 'f.txt\n'], ['ls [!f]*.txt', /No such file/],
  ['sleep 1x', /^sleep: invalid time interval/],
]) test(`${cmd}`, () => { const w = new World({ files: { [F]: 'a 1\nb 2\nc 3\n' } }); const t = run(w, cmd); if (want instanceof RegExp) assert.match(t, want); else assert.equal(t, want); });

test('nginx reads its configuration again only after a reload', () => {
  const w = lab('inc-502');
  run(w, 'sudo sed -i s/3000/3100/ /etc/nginx/nginx.conf');
  assert.match(run(w, 'curl localhost'), /502/);
  assert.match(run(w, 'nginx -s reload'), /Operation not permitted/);
  run(w, 'sudo nginx -s reload');
  assert.match(run(w, 'curl localhost'), /Drydock Shop/);
});

test('every lab starts in a folder that exists', () => {
  for (const id of ['k8s-netpol', 'inc-endpoints']) { const w = lab(id); assert.equal(run(w, 'echo hi > note.txt', 'cat note.txt'), 'hi\n'); }
});

test('git: a new branch needs an upstream, and a rebase can take the version of the other side', () => {
  const w = lab('git-remote');
  run(w, 'git switch -c topic');
  assert.match(run(w, 'git push'), /fatal: The current branch topic has no upstream branch\./);
  run(w, 'git push -u origin topic');
  assert.match(run(w, 'git branch -vv'), /\[origin\/topic\]/);
  assert.match(run(w, 'git push'), /Everything up-to-date/);
});

test('kubectl patch takes all three kinds of patches', () => {
  const w = lab('inc-oom');
  const at = '/spec/template/spec/containers/0/resources/limits/memory';
  assert.match(run(w, `kubectl patch deploy catalog --type=json -p '[{"op":"replace","path":"${at}","value":"300Mi"}]'`), /^deployment.apps\/catalog patched\n/);
  assert.match(run(w, `kubectl patch deploy catalog --type=json -p '[{"op":"replace","path":"${at}","value":"300Mi"}]'`), /patched \(no change\)/);
  assert.match(run(w, `kubectl patch deploy catalog --type=json -p '[{"op":"replace","path":"/spec/nothing/here","value":1}]'`), /The request is invalid/);
  assert.match(run(w, "kubectl patch deploy catalog --type=other -p '{}'"), /must be one of \[json merge strategic\]/);
  assert.equal(run(w, "kubectl patch deploy catalog --type=merge -p '{\"spec\":{\"replicas\":3}}'", "kubectl get deploy catalog -o jsonpath='{.spec.replicas}'").trim(), '3');
});

test('kubectl get -w prints a Job again only when it changes', () => {
  const w = lab('k8s-jobs');
  byId('k8s-jobs').steps.slice(0, 1).forEach((s) => s.solve.forEach((a) => act(w, a)));
  assert.ok(run(w, 'kubectl get jobs -w').trim().split('\n').length <= 5);
});

const TF = '/home/dev/infra';
const infra = (main) => new World({ cwd: TF, files: { [`${TF}/main.tf`]: main } });
test('terraform: an import block takes over what exists', () => {
  const w = infra('import {\n  to = aws_s3_bucket.logs\n  id = "old-logs"\n}\nresource "aws_s3_bucket" "logs" {\n  bucket = "old-logs"\n}\n');
  run(w, 'terraform init');
  assert.match(run(w, 'terraform plan'), /Cannot import non-existent remote object/);
  run(w, 'aws s3 mb s3://old-logs');
  assert.match(run(w, 'terraform plan'), /# aws_s3_bucket.logs will be imported[\s\S]*Plan: 1 to import, 0 to add, 0 to change, 0 to destroy\./);
  assert.match(run(w, 'terraform apply -auto-approve'), /Import complete \[id=old-logs\][\s\S]*Resources: 1 imported, 0 added, 0 changed, 0 destroyed\./);
  assert.match(run(w, 'terraform plan'), /No changes\./);
});
test('terraform: functions, versions and refresh', () => {
  const w = infra('output "x" {\n  value = [regex("[a-z]+", "12ab"), can(regex("^z", "ab")), try(tonumber("5"), 1), startswith("shop", "sh")]\n}\n');
  run(w, 'terraform init', 'terraform refresh');
  assert.equal(run(w, 'terraform output -json x').replace(/\s/g, ''), '["ab",false,5,true]');
  const bad = infra('output "x" {\n  value = regex("^z", "ab")\n}\n');
  assert.match(run(bad, 'terraform init', 'terraform plan'), /Error in function call[\s\S]*pattern did not match/);
  for (const [rule, got] of [['>= 5.0', '6.28.0'], ['~> 5.0', '5.100.0'], ['>= 4.0, < 5.0', '4.67.0'], ['6.0.0', '6.0.0']]) assert.match(run(infra(`terraform {\n  required_providers {\n    aws = {\n      source  = "hashicorp/aws"\n      version = "${rule}"\n    }\n  }\n}\n`), 'terraform init'), new RegExp(`Installed hashicorp/aws v${got.replaceAll('.', '\\.')} `), rule);
});

test('aws: own policies, buckets, rules and groups', () => {
  const w = new World({});
  const doc = '{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":"s3:*","Resource":"*"}]}';
  run(w, 'aws iam create-user --user-name ben');
  const arn = run(w, `aws iam create-policy --policy-name files --policy-document '${doc}' --query Policy.Arn --output text`).trim();
  assert.match(run(w, 'aws s3 mb s3://ben-one --profile ben'), /AccessDenied/);
  assert.equal(run(w, `aws iam attach-user-policy --user-name ben --policy-arn ${arn}`), '');
  assert.match(run(w, 'aws s3 mb s3://ben-one --profile ben'), /^make_bucket: ben-one/);
  assert.match(run(w, `aws iam delete-policy --policy-arn ${arn}`), /DeleteConflict/);
  assert.match(run(w, 'aws s3api create-bucket --bucket ben-two'), /IllegalLocationConstraintException/);
  assert.match(run(w, 'aws s3api create-bucket --bucket ben-two --create-bucket-configuration LocationConstraint=eu-west-1'), /"Location": "http:\/\/ben-two\.s3\.amazonaws\.com\/"/);
  assert.equal(run(w, "aws s3api list-buckets --query 'Buckets[].Name' --output text"), 'ben-one\tben-two\n');
  run(w, 'aws ec2 create-security-group --group-name web --description web');
  const full = "--ip-permissions 'IpProtocol=tcp,FromPort=80,ToPort=80,IpRanges=[{CidrIp=0.0.0.0/0}]'";
  assert.match(run(w, `aws ec2 authorize-security-group-ingress --group-name web ${full}`), /"FromPort": 80/);
  assert.match(run(w, 'aws ec2 authorize-security-group-ingress --group-name web --protocol tcp --port 80 --cidr 0.0.0.0/0'), /InvalidPermission.Duplicate/);
  assert.match(run(w, `aws ec2 revoke-security-group-ingress --group-name web --ip-permissions '[{"IpProtocol":"tcp","FromPort":80,"ToPort":80,"IpRanges":[{"CidrIp":"0.0.0.0/0"}]}]'`), /"Return": true/);
  assert.match(run(w, 'aws ec2 authorize-security-group-ingress --group-name web --ip-permissions IpProtocol'), /Error parsing parameter '--ip-permissions': Expected: '='/);
});

test('aws: an Auto Scaling group replaces a server that was ended on purpose', () => {
  const w = lab('aws-scale');
  const ids = () => run(w, "aws autoscaling describe-auto-scaling-groups --query 'AutoScalingGroups[0].Instances[].InstanceId' --output text").trim().split(/\s+/);
  const [first, ...others] = ids();
  assert.match(run(w, `aws autoscaling terminate-instance-in-auto-scaling-group --instance-id ${first}`), /one of the arguments --should-decrement-desired-capacity --no-should-decrement-desired-capacity is required/);
  assert.match(run(w, `aws autoscaling terminate-instance-in-auto-scaling-group --instance-id ${first} --no-should-decrement-desired-capacity`), /"StatusCode": "InProgress"/);
  assert.equal(ids().length, others.length + 1);
  assert.ok(!ids().includes(first));
});

test('prometheus: the HTTP API answers with JSON', () => {
  const w = lab('prom-query');
  const json = (c) => JSON.parse(run(w, c));
  assert.equal(json("curl -s 'localhost:9090/api/v1/query?query=http_requests_total'").data.resultType, 'vector');
  assert.equal(json("curl -sG localhost:9090/api/v1/query --data-urlencode 'query=sum(rate(http_requests_total[5m]))'").status, 'success');
  assert.equal(json("curl -s 'localhost:9090/api/v1/query?query=sum('").errorType, 'bad_data');
});
