// CI/CD, Terraform and monitoring labs.
import { newCluster } from '../sim/k8s.js';
import { makeService } from '../sim/linux.js';
import { seedRepo } from '../sim/git.js';
import { firing, query } from '../sim/prom.js';
import { plan } from '../sim/terraform.js';
import { deployYaml } from './containers.js';
import { emptyPlan } from './terraform.js';

const H = '/home/dev';
const REPO = `${H}/cart`;
const URL = 'git@drydock.example:team/cart.git';
const WF = `${REPO}/.github/workflows/ci.yml`;
const file = (w, p) => w.fs.get(p)?.c ?? '';
const lastRun = (w, f = () => true) => w.ci.runs.find(f);
const job = (r, re) => r?.jobs.find((j) => j.steps.some((s) => re.test(s.log) && s.status === 'success'));

const CART = 'export const total = (price, discount) => price - price * discount;\n';
const CART_BUG = 'export const total = (price, discount) => price - discount;\n';
const TEST = "import assert from 'node:assert';\nimport { test } from 'node:test';\nimport { total } from '../src/cart.js';\n\ntest('applies a 20 percent discount', () => assert.equal(total(100, 0.2), 80));\ntest('no discount keeps the price', () => assert.equal(total(50, 0), 50));\n";
const PKG = '{\n  "name": "cart",\n  "version": "1.0.0",\n  "scripts": {\n    "lint": "eslint .",\n    "test": "node --test"\n  }\n}\n';
export const cartFiles = { 'src/cart.js': CART, 'test/cart.test.js': TEST, 'package.json': PKG, 'package-lock.json': '{ "lockfileVersion": 3 }\n', '.gitignore': 'node_modules/\n' };
const CI = `name: ci
on:
  push:
    branches: [main]
  pull_request:

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
      - run: npm ci
      - run: npm run lint
      - run: npm test
`;

const SRV = "const http = require('http');\nhttp.createServer((req, res) => res.end('cart service')).listen(3000);\n";
const DF = 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nCMD ["node", "server.js"]\n';
const RELEASE = `name: release
on:
  push:
    branches: [main]

env:
  IMAGE: registry.example/cart

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: npm ci
      - run: npm test

  build:
    needs: test
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: docker/login-action@v3
        with:
          registry: registry.example
          username: ci
          password: \${{ secrets.REGISTRY_TOKEN }}
      - run: docker build -t $IMAGE:\${{ github.sha }} .
      - run: docker push $IMAGE:\${{ github.sha }}
`;
const DEPLOY = `
  deploy:
    needs: build
    runs-on: ubuntu-latest
    steps:
      - run: kubectl set image deploy/cart cart=$IMAGE:\${{ github.sha }}
      - run: kubectl rollout status deploy/cart
`;

export const cicdLabs = [
  {
    id: 'ci-first', title: 'Build your first pipeline', level: 'beginner', minutes: 14,
    intro: ['Continuous integration means every push is checked by a machine that has nothing but your repository. If it works there, it does not only work on your laptop.', 'This lab uses GitHub Actions syntax. A workflow has jobs, a job has steps, and each job starts on a clean machine.'],
    world: () => ({ cwd: REPO }),
    setup: (w) => { seedRepo(w, REPO, [{ msg: 'Add cart', files: cartFiles }], { url: URL }); },
    steps: [
      { do: 'Run the checks by hand first: install dependencies, then run the tests.', hint: '`npm ci`, then `npm test`', solve: ['npm ci', 'npm test'], check: (w) => w.saw(/# pass 2/), note: 'A pipeline automates commands you already trust. Never debug a new command inside CI.' },
      { do: 'Create `.github/workflows/ci.yml` that runs on `push`, with one job on `ubuntu-latest` that runs `npm ci` and `npm test`. Commit and push it.', hint: 'Open it with `edit .github/workflows/ci.yml`. A job needs `runs-on` and `steps`. Then `git add .`, `git commit -m "Add CI"`, `git push`.', solve: [{ edit: WF, content: 'name: ci\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - run: npm ci\n      - run: npm test\n' }, 'git add .', 'git commit -m "Add CI"', 'git push', 'gh run list'], check: (w) => w.ci.runs.length > 0, note: 'The push started a run. `gh run list` shows how it went.' },
      { do: 'Get the pipeline to pass. If a run fails, read the log of the failed step.', hint: '`gh run view --log-failed`. The runner starts with an empty disk, so the first step must be `- uses: actions/checkout@v4`.', solve: ['gh run view --log-failed', { edit: WF, content: 'name: ci\non: push\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci\n      - run: npm test\n' }, 'git commit -am "Check out the code first"', 'git push', 'gh run view'], check: (w) => w.ci.runs[0]?.status === 'success' && !!job(w.ci.runs[0], /# pass 2/), note: 'Forgetting checkout is the classic first mistake. The runner does not know about your repository until you fetch it.' },
    ],
  },
  {
    id: 'ci-gate', title: 'Stop bugs before they reach main', level: 'intermediate', minutes: 15,
    intro: ['A pipeline that people can ignore is only a report. A gate is a pipeline that must pass before a change can merge.', 'This repository protects `main`: direct pushes are refused, and a pull request needs a green run.'],
    world: () => ({ cwd: REPO }),
    setup: (w) => { seedRepo(w, REPO, [{ msg: 'Add cart', files: { ...cartFiles, '.github/workflows/ci.yml': CI } }], { url: URL }); w.remotes[URL].protected = ['main']; w.remotes[URL].requireChecks = true; w.fs.seed({ [`${REPO}/src/cart.js`]: `const debug = true;\n${CART_BUG}` }, 'dev'); },
    steps: [
      { do: 'Someone has "simplified" `src/cart.js`. Put that change on a new branch named `simplify-total`, commit it and push the branch.', hint: '`git switch -c simplify-total`, `git commit -am "Simplify total"`, `git push -u origin simplify-total`', solve: ['git switch -c simplify-total', 'git commit -am "Simplify total"', 'git push -u origin simplify-total'], check: (w) => !!w.remotes[URL].heads['simplify-total'], note: 'The workflow runs for pull requests and for `main`, so nothing has started yet.' },
      { do: 'Open a pull request and try to merge it.', hint: '`gh pr create --title "Simplify total"`, then `gh pr merge`', solve: ['gh pr create --title "Simplify total"', 'gh pr merge'], check: (w) => w.saw(/required status checks have not passed/) || !!w.remotes[URL].prs?.some((p) => p.state === 'MERGED'), note: 'The gate held. Now find out what it caught.' },
      { do: 'Fix everything the pipeline complains about and push to the same branch until it is green. The next failure may only appear after you fix the first.', hint: '`gh run view --log-failed`. Remove the unused variable. The discount is a fraction, so the total is `price - price * discount`. Check locally with `npm ci && npm run lint && npm test`.', solve: ['gh run view --log-failed', { edit: `${REPO}/src/cart.js`, content: CART.replace('price - price * discount', 'price * (1 - discount)') }, 'npm ci', 'npm run lint', 'npm test', 'git commit -am "Apply the discount as a fraction"', 'git push origin simplify-total', 'gh pr checks'], check: (w) => { const h = w.remotes[URL].heads['simplify-total']; const r = lastRun(w, (x) => x.sha === h); return r?.status === 'success' && !!job(r, /# pass 2/); }, note: 'Lint ran first because it is fast. Put cheap checks before slow ones so people get answers sooner.' },
      { do: 'Merge the pull request, now that it is allowed.', hint: '`gh pr merge`', solve: ['gh pr merge'], check: (w) => w.remotes[URL].prs?.some((p) => p.state === 'MERGED') && lastRun(w)?.branch === 'main' && lastRun(w).status === 'success', note: 'The pipeline ran again on `main`, because the merged result is what you ship.' },
    ],
  },
  {
    id: 'cd-deploy', title: 'From commit to cluster', level: 'advanced', minutes: 20,
    intro: ['Continuous delivery takes the commit that passed its tests, builds one image from it, and promotes that exact image.', 'Tagging images with the commit ID means you can always answer "what is running right now?". A tag like `latest` cannot tell you.'],
    world: () => ({ cwd: REPO, k8s: newCluster({ manifests: [deployYaml('cart', 'nginx:1.27', 2)] }) }),
    setup: (w) => { seedRepo(w, REPO, [{ msg: 'Add cart service', files: { ...cartFiles, 'server.js': SRV, Dockerfile: DF, '.github/workflows/release.yml': RELEASE } }], { url: URL }); },
    steps: [
      { do: 'Read `.github/workflows/release.yml`, then trigger it with an empty commit and see which job fails.', hint: '`git commit --allow-empty -m "Trigger release"`, `git push`, `gh run view`', solve: ['cat .github/workflows/release.yml', 'git commit --allow-empty -m "Trigger release"', 'git push', 'gh run view', 'gh run view --log-failed'], check: (w) => w.ci.runs.length > 0 && w.saw(/build/), note: 'Tests pass, and then the registry login fails because the secret does not exist.' },
      { do: 'Add the missing `REGISTRY_TOKEN` secret (any value) and rerun the workflow.', hint: '`gh secret set REGISTRY_TOKEN --body practice-token`, then `gh run rerun <id>` with the ID from `gh run list`', solve: ['gh secret set REGISTRY_TOKEN --body practice-token', "gh run rerun $(gh run list | awk 'NR==2 {print $5}')", 'gh run view'], check: (w) => Object.keys(w.docker.registry).some((k) => k.startsWith('registry.example/cart:')), note: 'Secrets are injected at run time and masked in logs. They never belong in the workflow file.' },
      { do: 'Add a `deploy` job that waits for `build`, points `deploy/cart` at the new image with `kubectl set image`, and waits for the rollout. Push it.', hint: 'Give it `needs: build`. Steps: `kubectl set image deploy/cart cart=$IMAGE:${{ github.sha }}` and `kubectl rollout status deploy/cart`.', solve: [{ edit: `${REPO}/.github/workflows/release.yml`, content: RELEASE + DEPLOY }, 'git commit -am "Deploy after build"', 'git push', 'gh run view', 'kubectl get pods'], check: (w) => { const img = w.k8s.objs['Deployment/default/cart'].spec.template.spec.containers[0].image; const p = w.k8s.pods.filter((x) => x.deploy === 'cart'); return img === `registry.example/cart:${w.remotes[URL].heads.main}` && p.length === 2 && p.every((x) => x.ready); }, note: 'The image tag equals the commit on `main`. `rollout status` makes the pipeline fail if the release is not healthy, instead of reporting success too early.' },
    ],
  },
];

// ---- Terraform --------------------------------------------------------------------------------

const TF = `${H}/infra`;
const tf = (w) => w.tf[TF] ?? { state: [] };
const cloud = (w, t) => Object.values(w.cloud).filter((x) => x.type === t);
const settled = (w) => { try { return plan(w, TF).actions.length === 0; } catch { return false; } };
const PROVIDER = 'provider "aws" {\n  region = "eu-west-1"\n}\n';

export const terraformLabs = [
  {
    id: 'tf-first', title: 'Your first infrastructure as code', level: 'beginner', minutes: 14,
    intro: ['Terraform compares three things: your code, its state file, and what really exists. A plan is the list of changes that would make them agree.', 'Read every plan before you apply it. `+` creates, `~` changes, `-` destroys, and `-/+` destroys and recreates.'],
    world: () => ({ cwd: TF, files: { [`${TF}/provider.tf`]: PROVIDER, [`${TF}/main.tf`]: 'resource "aws_vpc" "main" {\n  cidr_block = "10.0.0.0/16"\n\n  tags = {\n    Name = "practice"\n  }\n}\n' } }),
    steps: [
      { do: 'Initialize the project, then preview what Terraform would do.', hint: '`terraform init`, then `terraform plan`', solve: ['terraform init', 'terraform plan'], check: (w) => w.saw(/Plan: 1 to add/), note: '`init` downloads the AWS provider. `plan` changes nothing, so run it as often as you like.' },
      { do: 'Apply it. Terraform will ask you to confirm with `yes`.', hint: '`terraform apply`, then type `yes`', solve: ['terraform apply', 'yes'], check: (w) => cloud(w, 'aws_vpc').length === 1, note: 'Check from the other side with `aws ec2 describe-vpcs`.' },
      { do: 'Add an `aws_subnet` named `app` to `main.tf` with `cidr_block = "10.0.1.0/24"`. Use the VPC’s ID by reference instead of pasting it. Apply.', hint: 'Set `vpc_id = aws_vpc.main.id`. The reference also tells Terraform to create the VPC first.', solve: [{ edit: `${TF}/main.tf`, content: 'resource "aws_vpc" "main" {\n  cidr_block = "10.0.0.0/16"\n\n  tags = {\n    Name = "practice"\n  }\n}\n\nresource "aws_subnet" "app" {\n  vpc_id     = aws_vpc.main.id\n  cidr_block = "10.0.1.0/24"\n}\n' }, 'terraform apply -auto-approve'], check: (w) => { const s = tf(w).state.find((x) => x.addr === 'aws_subnet.app'); const v = tf(w).state.find((x) => x.type === 'aws_vpc'); return !!s && s.attrs.vpc_id === v?.id && /vpc_id\s*=\s*aws_vpc\./.test(file(w, `${TF}/main.tf`)); }, note: 'References build the dependency graph. You never have to order resources by hand.' },
      { do: 'Run the plan once more and confirm that there is nothing left to do.', hint: '`terraform plan`', solve: ['terraform plan'], check: (w) => emptyPlan(w) && settled(w), note: 'An empty plan is the goal. It means code and reality agree.' },
    ],
  },
  {
    id: 'tf-refactor', title: 'Refactor without destroying anything', level: 'advanced', minutes: 18,
    intro: ['Terraform tracks each resource by its address. Rename it in code and Terraform sees one thing to destroy and another to create.', '`count` numbers instances, so removing the first one shifts all the rest. `for_each` gives each instance a stable name. You will move from one to the other with live buckets.'],
    world: () => ({ cwd: TF, files: { [`${TF}/provider.tf`]: PROVIDER, [`${TF}/main.tf`]: 'variable "teams" {\n  default = ["ads", "billing", "search"]\n}\n\nresource "aws_s3_bucket" "logs" {\n  count  = 3\n  bucket = "drydock-logs-${var.teams[count.index]}"\n}\n' } }),
    setup: (w) => { w.exec('terraform init'); w.exec('terraform apply -auto-approve'); w.fs.seed({ [`${TF}/BUCKETS.md`]: 'These buckets hold audit logs. They must not be deleted.\n' }, 'dev'); w.seen = []; w.originalBuckets = Object.keys(w.cloud).sort().join(); },
    steps: [
      { do: 'See how Terraform addresses the three existing buckets.', hint: '`terraform state list`', solve: ['terraform state list'], check: (w) => w.saw(/aws_s3_bucket\.logs\[2\]/), note: 'If you removed "ads" from the list, index 0 would become "billing", and Terraform would replace buckets that nobody meant to touch.' },
      { do: 'Change the resource to use `for_each = toset(var.teams)` and `each.key`. Run a plan, but do not apply it.', hint: 'Replace the `count` line, and use `bucket = "drydock-logs-${each.key}"`.', solve: [{ edit: `${TF}/main.tf`, content: 'variable "teams" {\n  default = ["ads", "billing", "search"]\n}\n\nresource "aws_s3_bucket" "logs" {\n  for_each = toset(var.teams)\n  bucket   = "drydock-logs-${each.key}"\n}\n' }, 'terraform plan'], check: (w) => /for_each/.test(file(w, `${TF}/main.tf`)) && w.saw(/3 to add, 0 to change, 3 to destroy/), note: 'Three to destroy. Applying this would delete the audit logs. This is why you read plans.' },
      { do: 'Tell Terraform these are the same buckets under new addresses, until the plan shows nothing to add or destroy. Then apply.', hint: 'Either add `moved { from = aws_s3_bucket.logs[0]  to = aws_s3_bucket.logs["ads"] }` blocks, or run `terraform state mv \'aws_s3_bucket.logs[0]\' \'aws_s3_bucket.logs["ads"]\'` for each one.', solve: [{ edit: `${TF}/moved.tf`, content: ['ads', 'billing', 'search'].map((t, i) => `moved {\n  from = aws_s3_bucket.logs[${i}]\n  to   = aws_s3_bucket.logs["${t}"]\n}\n`).join('\n') }, 'terraform plan', 'terraform apply -auto-approve', 'terraform state list'], check: (w) => ['ads', 'billing', 'search'].every((t) => tf(w).state.some((x) => x.addr === `aws_s3_bucket.logs["${t}"]` && x.id === `drydock-logs-${t}`)) && Object.keys(w.cloud).sort().join() === w.originalBuckets && settled(w), note: '`moved` blocks are reviewed in a pull request and work for everyone who applies the code. `state mv` is a one-off change on the side.' },
    ],
  },
  {
    id: 'tf-import', title: 'Adopt what was built by hand', level: 'intermediate', minutes: 15,
    intro: ['Most real accounts contain things someone clicked together. Import brings an existing object under Terraform without recreating it.', 'Import only fills the state. You still have to write matching code, and an empty plan is the proof that you did.'],
    world: () => ({ cwd: TF, files: { [`${TF}/provider.tf`]: PROVIDER }, cloud: { 'i-0abc123def456': { type: 'aws_instance', attrs: { ami: 'ami-0f1e2d3c', instance_type: 't3.small', tags: { Name: 'legacy-billing' } } } } }),
    steps: [
      { do: 'Find the hand-made server in the account and note its ID, type, AMI and tags.', hint: '`aws ec2 describe-instances`. The type is `InstanceType`, and the AMI is `ImageId`.', solve: ['aws ec2 describe-instances'], check: (w) => w.saw(/i-0abc123def456/), note: 'Nobody remembers who created it, and it runs billing. That is very common.' },
      { do: 'Write a matching `aws_instance` named `billing` in `main.tf`, initialize, and import the server.', hint: '`ami`, `instance_type` and `tags` must match. Then `terraform init` and `terraform import aws_instance.billing i-0abc123def456`.', solve: [{ edit: `${TF}/main.tf`, content: 'resource "aws_instance" "billing" {\n  ami           = "ami-0f1e2d3c"\n  instance_type = "t3.small"\n\n  tags = {\n    Name = "legacy-billing"\n  }\n}\n' }, 'terraform init', 'terraform import aws_instance.billing i-0abc123def456'], check: (w) => tf(w).state.some((x) => x.addr === 'aws_instance.billing' && x.id === 'i-0abc123def456'), note: 'Terraform now considers itself the owner of that server.' },
      { do: 'Get to an empty plan. If the plan shows a change, adjust the code to match reality, not the other way round.', hint: '`terraform plan`. Watch out for `forces replacement` on the AMI.', solve: ['terraform plan'], check: (w) => settled(w) && !!w.cloud['i-0abc123def456'] && emptyPlan(w), note: 'Applying a mismatched AMI would have replaced the billing server.' },
      { do: 'Protect it: make Terraform refuse to destroy this instance, and check that `terraform destroy` fails.', hint: 'Inside the resource add `lifecycle { prevent_destroy = true }` on separate lines.', solve: [{ edit: `${TF}/main.tf`, content: 'resource "aws_instance" "billing" {\n  ami           = "ami-0f1e2d3c"\n  instance_type = "t3.small"\n\n  tags = {\n    Name = "legacy-billing"\n  }\n\n  lifecycle {\n    prevent_destroy = true\n  }\n}\n' }, 'terraform destroy'], check: (w) => w.saw(/lifecycle\.prevent_destroy/) && !!w.cloud['i-0abc123def456'], note: 'Use it on databases, state buckets and anything else you would hate to rebuild.' },
    ],
  },
];

// ---- Monitoring -------------------------------------------------------------------------------

const P = 'http://localhost:9090';
const RULES = '/etc/prometheus/rules/shop.yml';
export function httpMetrics(list) {
  const out = [];
  for (const s of list) {
    const { ok, err = 0, fast = 0.9, ...labels } = s;
    out.push({ name: 'http_requests_total', labels: { ...labels, status: '200' }, v: Math.round(ok * 86400), r: ok }, { name: 'http_requests_total', labels: { ...labels, status: '500' }, v: Math.round(err * 3600), r: err });
    const all = ok + err;
    for (const [le, part] of [['0.1', fast * 0.6], ['0.3', fast], ['1', fast + (1 - fast) * 0.5], ['3', 1], ['+Inf', 1]]) out.push({ name: 'http_request_duration_seconds_bucket', labels: { ...labels, le }, v: Math.round(all * part * 86400), r: all * part });
  }
  return out;
}
export const promService = () => makeService('prometheus', { desc: 'Prometheus monitoring', user: 'prometheus', port: 9090, body: 'Prometheus\n', exec: '/usr/bin/prometheus --config.file=/etc/prometheus/prometheus.yml' });
const shopWorld = () => ({ services: { prometheus: promService() }, metrics: [...httpMetrics([{ service: 'web', ok: 120, err: 0.1, fast: 0.97 }, { service: 'search', ok: 40, err: 0.1, fast: 0.55 }, { service: 'checkout', ok: 9, err: 1, fast: 0.92 }]), { name: 'up', labels: { job: 'web' }, v: 1 }, { name: 'up', labels: { job: 'checkout' }, v: 1 }], files: { '/etc/prometheus/rules': null } });
// The same number in an answer of the HTTP API, which some people ask with curl.
const near = (w, service, want, by = 0.001) => w.seen.some((s) => [...s.matchAll(/"metric":\{"service":"(\w+)"\},"value":\[[\d.]+,"([\d.]+)"\]/g)].some((m) => m[1] === service && Math.abs(m[2] - want) <= by));
const promql = (q) => `promtool query instant ${P} '${q}'`;

export const monitoringLabs = [
  {
    id: 'prom-query', title: 'Ask the right questions in PromQL', level: 'intermediate', minutes: 16,
    intro: ['Prometheus stores counters that only go up. The raw number means little, so ask how fast it grows with `rate()`.', 'Three signals tell you how a service feels to its users: traffic, errors and latency. You will work out all three.'],
    world: shopWorld,
    steps: [
      { do: 'See which metrics exist (`metrics` lists them), then query `http_requests_total` as it is.', hint: `\`${promql('http_requests_total')}\``, solve: ['metrics', promql('http_requests_total')], check: (w) => w.saw(/http_requests_total\{.*\} => \d|"__name__":"http_requests_total"/), note: 'Millions of requests since the process started. That does not tell you whether anything is wrong now.' },
      { do: 'Traffic: get requests per second for each `service` over the last 5 minutes.', hint: '`sum by (service) (rate(http_requests_total[5m]))`', solve: [promql('sum by (service) (rate(http_requests_total[5m]))')], check: (w) => w.saw(/\{service="checkout"\} => 10(\s|$)/m) || near(w, 'checkout', 10), note: 'Always take `rate()` first and `sum()` second. The other way round breaks when a counter resets.' },
      { do: 'Errors: get the fraction of requests with status 500 for each service.', hint: 'Divide two sums: `sum by (service) (rate(http_requests_total{status="500"}[5m])) / sum by (service) (rate(http_requests_total[5m]))`', solve: [promql('sum by (service) (rate(http_requests_total{status="500"}[5m])) / sum by (service) (rate(http_requests_total[5m]))')], check: (w) => w.saw(/\{service="checkout"\} => 0\.(1|10{4,}\d*|09{4,}\d*)(\s|$)/m) || near(w, 'checkout', 0.1), note: 'Checkout fails 1 request in 10. By raw error count it would hardly stand out. Ratios reveal it.' },
      { do: 'Latency: estimate the 95th percentile response time for each service.', hint: '`histogram_quantile(0.95, sum by (service, le) (rate(http_request_duration_seconds_bucket[5m])))`', solve: [promql('histogram_quantile(0.95, sum by (service, le) (rate(http_request_duration_seconds_bucket[5m])))')], check: (w) => w.seen.some((s) => /\{service="search"\} => 2\.\d+/.test(s) && /service="web"/.test(s)) || near(w, 'search', 2.5, 0.5), note: 'One search in twenty takes over 2 seconds. An average would have hidden that. Keep the `le` label or the calculation cannot work.' },
    ],
  },
  {
    id: 'prom-alert', title: 'Write an alert people will trust', level: 'advanced', minutes: 16,
    intro: ['An alert should mean that users are affected and someone must act now. Everything else belongs on a dashboard.', 'Alert on symptoms, such as error ratio, and not on causes, such as CPU. Use `for` so that a short blip does not wake anyone.'],
    world: () => ({ ...shopWorld(), files: { [RULES]: 'groups:\n  - name: shop\n    rules:\n      - alert: AnyErrors\n        expr: rate(http_requests_total{status="500"}[5m]) > 0\n        labels:\n          severity: page\n' } }),
    steps: [
      { do: 'Load the existing rules by reloading Prometheus, then see which alerts fire.', hint: '`sudo systemctl reload prometheus`, then `amtool alert`', solve: ['sudo systemctl reload prometheus', 'amtool alert'], check: (w) => w.saw(/AnyErrors[\s\S]*service\W+web/), note: 'It pages for every service, including `web`, where 0.08% of requests fail. After a week of this, people mute the channel.' },
      { do: 'Replace it in `/etc/prometheus/rules/shop.yml` with an alert named `HighErrorRatio` that fires when more than 5% of a service’s requests fail. Add `for: 10m`. Check the file.', hint: '`sudo edit /etc/prometheus/rules/shop.yml`. Use the ratio of two `sum by (service)` rates, followed by `> 0.05`. Then `promtool check rules <file>`.', solve: [{ edit: RULES, root: true, content: 'groups:\n  - name: shop\n    rules:\n      - alert: HighErrorRatio\n        expr: |\n          sum by (service) (rate(http_requests_total{status="500"}[5m]))\n            / sum by (service) (rate(http_requests_total[5m])) > 0.05\n        for: 10m\n        labels:\n          severity: page\n' }, `promtool check rules ${RULES}`], check: (w) => /alert:\s*["']?HighErrorRatio/.test(file(w, RULES)) && /for:\s*["']?10m/.test(file(w, RULES)) && !/AnyErrors/.test(file(w, RULES)) && w.saw(/SUCCESS: 1 rules/), note: '`promtool check rules` belongs in CI, next to your linters.' },
      { do: 'Add a `summary` annotation that says what is happening to users. Reload, and confirm that only `checkout` fires.', hint: 'Under the rule add `annotations:` with `summary: Checkout or another service is failing for many users`. Then reload and run `amtool alert`.', solve: [{ edit: RULES, root: true, content: 'groups:\n  - name: shop\n    rules:\n      - alert: HighErrorRatio\n        expr: |\n          sum by (service) (rate(http_requests_total{status="500"}[5m]))\n            / sum by (service) (rate(http_requests_total[5m])) > 0.05\n        for: 10m\n        labels:\n          severity: page\n        annotations:\n          summary: More than 5% of requests are failing. Users cannot complete orders.\n' }, 'sudo systemctl reload prometheus', 'amtool alert'], check: (w) => { const a = firing(w); return a.length === 1 && a[0].name === 'HighErrorRatio' && a[0].labels.service === 'checkout' && a[0].summary.length > 10; }, note: 'One alert, one real problem, and a sentence that tells a sleepy engineer what is at stake. Linking a runbook would make it better still.' },
    ],
  },
];
export { settled, query, TF, PROVIDER, REPO, URL, CART, CART_BUG };
