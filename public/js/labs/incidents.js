// Incident drills: a broken system, an alert and goals. Goals are judged on state, all at the same time.
import { newCluster, endpoints } from '../sim/k8s.js';
import { makeService } from '../sim/linux.js';
import { seedRepo, treeOf, headId } from '../sim/git.js';
import { APPS, deployYaml, svcYaml } from './containers.js';
import { cartFiles, httpMetrics, promService, settled, TF, PROVIDER, REPO, URL, CART } from './delivery.js';

const H = '/home/dev';
const get = (w, url) => { const r = w.http(url); return r.code === 200 ? r.body : ''; };
const pods = (w, d) => w.k8s.pods.filter((p) => p.deploy === d);
const allReady = (w, d, n) => pods(w, d).length === n && pods(w, d).every((p) => p.ready);
const dep = (w, d) => w.k8s.objs[`Deployment/default/${d}`];
const M = `${H}/manifests`;

const nginx = (o = {}) => makeService('nginx', { desc: 'A high performance web server', user: 'www-data', root: '/var/www/html', portFrom: { file: '/etc/nginx/nginx.conf', re: '^\\s*listen\\s+(\\d+)' }, requires: [{ file: '/etc/nginx/nginx.conf', re: '^\\s*listen\\s+\\d+;', err: 'nginx: [emerg] unexpected end of parameter in /etc/nginx/nginx.conf' }], ...o });
const NGX = 'http {\n  server {\n    listen 80;\n    root /var/www/html;\n  }\n}\n';

export const incidents = [
  {
    id: 'inc-port', title: 'The website will not start', level: 'beginner', minutes: 8, topic: 'Linux',
    pager: 'SEV-2. The shop is down after last night’s maintenance reboot. nginx refuses to start. Get the site back and make sure it stays back.',
    world: () => ({ services: { nginx: nginx({ state: 'failed', log: ['Jan 04 08:58:11 drydock nginx[812]: bind() to 0.0.0.0:80 failed (98: Address already in use)', 'Jan 04 08:58:11 drydock nginx[812]: Main process exited, code=exited, status=1/FAILURE'] }), apache2: makeService('apache2', { desc: 'The Apache HTTP Server', port: 80, body: '<h1>Apache2 Default Page</h1>\n', restart: true, exec: '/usr/sbin/apache2 -k start' }) }, files: { '/etc/nginx/nginx.conf': NGX, '/var/www/html/index.html': '<h1>Drydock Shop</h1>\n' } }),
    goals: [
      { text: 'The shop page is served on port 80', check: (w) => /Drydock Shop/.test(get(w, 'http://localhost')) },
      { text: 'The fix survives the next reboot', check: (w) => w.services.nginx.enabled && !w.services.apache2.enabled },
    ],
    hints: ['Read why it failed: `journalctl -u nginx`.', 'Something else holds port 80. `sudo ss -ltnp` shows what.', 'Killing apache2 is not enough, because systemd brings it back. Stop it and disable it.'],
    solve: ['systemctl status nginx', 'sudo ss -ltnp', 'sudo systemctl disable --now apache2', 'sudo systemctl start nginx', 'curl localhost'],
    debrief: 'The reboot started apache2, which had been installed as a dependency and enabled by default. It took port 80 before nginx could. Uninstalling packages you do not use prevents this class of problem.',
  },
  {
    id: 'inc-disk', title: 'The disk is full, but nothing is there', level: 'advanced', minutes: 15, topic: 'Linux',
    pager: 'SEV-1. Orders are failing with "No space left on device". A colleague has already deleted the big log file, and it did not help. Free at least 5 GB without losing order data.',
    world: () => ({
      disk: { dev: '/dev/sda1', total: 20e9, base: 6e9 },
      services: { orders: makeService('orders', { desc: 'Order processing', user: 'orders', port: 8080, body: 'orders ok\n', exec: '/opt/orders/bin/orders', open: ['/var/log/orders/debug.log'], requires: [{ free: 1e6, err: 'write /var/lib/orders/journal: no space left on device' }], log: ['Jan 04 08:40:02 drydock orders[7413]: write /var/lib/orders/journal: no space left on device'] }), logrotate: makeService('logrotate', { desc: 'Rotate log files', state: 'inactive' }) },
      ghosts: [{ path: '/var/log/orders/debug.log', size: 11.4e9, svc: 'orders' }],
      files: { '/var/lib/orders/orders.db': { c: 'SQLite format 3\n', s: 2.1e9, o: 'orders' }, '/var/log/orders/access.log': { c: 'GET /orders 200\n', s: 9e6, o: 'orders' }, '/var/cache/apt/archives/old.deb': { c: '', s: 6.2e8 }, '/etc/orders/orders.conf': 'log_level=debug\nlog_file=/var/log/orders/debug.log\n' },
    }),
    goals: [
      { text: 'At least 5 GB is free', check: (w) => w.disk.total - w.used() >= 5e9 },
      { text: 'The orders service is running and answering on port 8080', check: (w) => /orders ok/.test(get(w, 'http://localhost:8080')) },
      { text: 'The order database is intact', check: (w) => w.fs.size('/var/lib/orders/orders.db') === 2.1e9 },
      { text: 'It will not fill up again: the log level is no longer debug', check: (w) => /^log_level=(info|warn|warning|error)\s*$/m.test(w.fs.get('/etc/orders/orders.conf')?.c ?? '') },
    ],
    hints: ['Compare `df -h` with `sudo du -sh /*`. The numbers do not add up.', 'A deleted file keeps its space while a process has it open. `sudo lsof +L1` lists those files.', 'Restarting the process closes the file and releases the space. Then fix the reason the log grew.'],
    solve: ['df -h', 'sudo du -sh /var', 'sudo lsof +L1', 'sudo systemctl restart orders', 'df -h', 'sudo sed -i s/debug$/info/ /etc/orders/orders.conf', 'sudo sed -i s/log_level=debug/log_level=info/ /etc/orders/orders.conf', 'curl localhost:8080'],
    debrief: 'Deleting a file removes its name. The data stays until the last process closes it. Next time, empty an open log with `truncate -s 0 file`, which frees space at once without a restart. Rotate logs, and alert at 80% disk use.',
  },
  {
    id: 'inc-502', title: '502 Bad Gateway', level: 'intermediate', minutes: 10, topic: 'Linux',
    pager: 'SEV-1. Every page returns 502 since the 09:00 deploy. The app team says their service is healthy. The proxy team says nginx is healthy. Both are right.',
    world: () => ({ services: { nginx: nginx({ root: null, upstream: { file: '/etc/nginx/nginx.conf', re: 'proxy_pass\\s+http://127\\.0\\.0\\.1:(\\d+)' }, log: ['Jan 04 09:01:44 drydock nginx[733]: connect() failed (111: Connection refused) while connecting to upstream, upstream: "http://127.0.0.1:3000/"'] }), shop: makeService('shop', { desc: 'Shop application', user: 'shop', portFrom: { file: '/etc/shop/shop.env', re: '^PORT=(\\d+)' }, body: '<h1>Drydock Shop</h1>\n', exec: '/usr/bin/node /opt/shop/server.js', log: ['Jan 04 09:00:12 drydock shop[901]: release 2027.01.04 started', 'Jan 04 09:00:13 drydock shop[901]: listening on 127.0.0.1:3100'] }) }, files: { '/etc/nginx/nginx.conf': 'http {\n  server {\n    listen 80;\n    location / {\n      proxy_pass http://127.0.0.1:3000;\n    }\n  }\n}\n', '/etc/shop/shop.env': '# 2027.01.04: moved off port 3000, now used by the metrics agent\nPORT=3100\n' } }),
    goals: [
      { text: 'http://localhost returns the shop page', check: (w) => /Drydock Shop/.test(get(w, 'http://localhost')) },
      { text: 'The app stays on its new port, 3100', check: (w) => /^PORT=3100$/m.test(w.fs.get('/etc/shop/shop.env')?.c ?? '') },
    ],
    hints: ['A 502 comes from the proxy: it could not get an answer from the app. See `journalctl -u nginx`.', 'Compare the port nginx calls with the port the app uses: `sudo ss -ltnp` and `cat /etc/nginx/nginx.conf`.', 'Point `proxy_pass` at 3100, test with `sudo nginx -t`, then reload.'],
    solve: ['curl -i localhost', 'journalctl -u nginx', 'sudo ss -ltnp', 'cat /etc/shop/shop.env', 'sudo sed -i s/:3000/:3100/ /etc/nginx/nginx.conf', 'sudo nginx -t', 'sudo systemctl reload nginx', 'curl localhost'],
    debrief: 'Each team checked its own half. The fault was in the agreement between them. A check that makes a request through the proxy right after the deploy would have caught it in seconds.',
  },
  {
    id: 'inc-forcepush', title: 'Someone force-pushed main', level: 'advanced', minutes: 15, topic: 'Git',
    pager: 'SEV-2. Two commits have vanished from main: "Add refunds" and "Fix currency rounding". A teammate force-pushed an old branch over them. Your clone still has not fetched the damage. Restore main without losing the teammate’s new commit.',
    world: () => ({ cwd: REPO }),
    setup: (w) => {
      const r = seedRepo(w, REPO, [{ msg: 'Add cart', files: { 'src/cart.js': CART } }, { msg: 'Add refunds', files: { 'src/refunds.js': 'refund();\n' } }, { msg: 'Fix currency rounding', files: { 'src/round.js': 'round2();\n' } }], { url: URL });
      const rem = w.remotes[URL];
      const first = Object.keys(r.objects)[0];
      const id = 'f'.repeat(4) + first.slice(4);
      rem.objects[id] = { tree: { ...r.objects[first].tree, 'src/vouchers.js': 'voucher();\n' }, parents: [first], msg: 'Add vouchers', author: 'Sam <sam@example.com>', date: w.now().toUTCString() };
      rem.heads.main = id;
    },
    goals: [
      { text: 'origin/main contains refunds and the rounding fix', check: (w) => { const t = w.remotes[URL]; const f = t.objects[t.heads.main].tree; return 'src/refunds.js' in f && 'src/round.js' in f; } },
      { text: 'origin/main also contains the teammate’s vouchers', check: (w) => { const t = w.remotes[URL]; return 'src/vouchers.js' in t.objects[t.heads.main].tree; } },
      { text: 'Your local main matches origin/main', check: (w) => w.repos[REPO].heads.main === w.remotes[URL].heads.main && 'src/vouchers.js' in treeOf(w.repos[REPO], headId(w.repos[REPO])) },
    ],
    hints: ['Run `git fetch`, then `git log --oneline --graph --all`. Your local `main` still has both commits.', 'You do not need another force push. Combine the two histories.', '`git merge origin/main` or `git rebase origin/main`, then a normal `git push origin main`.'],
    solve: ['git fetch', 'git log --oneline --graph --all', 'git merge origin/main', 'git push origin main'],
    debrief: 'Any up-to-date clone is a full backup, so the first move is to tell everyone not to pull. Then protect `main` on the server so that force pushes are refused.',
  },
  {
    id: 'inc-compose', title: 'It works on my machine', level: 'intermediate', minutes: 12, topic: 'Docker',
    pager: 'SEV-3. A new hire has cloned the project and `docker compose up` gives a page that never loads. Two separate mistakes are hiding here. Get http://localhost:8080 to answer.',
    world: () => ({ cwd: `${H}/orders`, files: { [`${H}/orders/app/server.js`]: "const http = require('http');\nconst db = required('DATABASE_URL');\n\nhttp.createServer((req, res) => res.end('Orders are open')).listen(3000, '127.0.0.1');\n", [`${H}/orders/app/Dockerfile`]: 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nCMD ["node", "server.js"]\n', [`${H}/orders/compose.yaml`]: 'services:\n  app:\n    build: ./app\n    ports:\n      - "8080:3000"\n    environment:\n      DATABASE_URL: postgres://app:practice@localhost:5432/orders\n    depends_on: [db]\n  db:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_PASSWORD: practice\n' } }),
    goals: [
      { text: 'Both services are running', check: (w) => ['app', 'db'].every((s) => w.docker.containers.some((c) => c.service === s && c.status === 'running')) },
      { text: 'http://localhost:8080 answers', check: (w) => /Orders are open/.test(get(w, 'http://localhost:8080')) },
    ],
    hints: ['Start it and read `docker compose logs app`. Inside a container, what does `localhost` mean?', 'After that fix the app runs, but the connection is reset. Check which address the app listens on.', 'A server bound to 127.0.0.1 only accepts connections from inside its own container. Listen on 0.0.0.0, then rebuild with `docker compose up -d --build`.'],
    solve: ['docker compose up -d', 'docker compose logs app', 'sed -i s/@localhost/@db/ compose.yaml', 'docker compose up -d', 'curl localhost:8080', "sed -i s/127.0.0.1/0.0.0.0/ app/server.js", 'docker compose up -d --build', 'curl localhost:8080'],
    debrief: 'Both mistakes come from the same idea: `localhost` inside a container is the container itself. Reach other services by name, and listen on all interfaces.',
  },
  {
    id: 'inc-oom', title: 'CrashLoopBackOff at peak hours', level: 'intermediate', minutes: 10, topic: 'Kubernetes',
    pager: 'SEV-1. The catalog is down. Pods restart every few seconds. The logs just stop, with no error. The new catalog release loads more data than the old one did.',
    world: () => ({ cwd: M, k8s: newCluster({ manifests: [deployYaml('catalog', 'shop/catalog:3.1', 2, '          resources:\n            requests:\n              memory: 64Mi\n              cpu: 100m\n            limits:\n              memory: 128Mi\n'), svcYaml('catalog', 80, 8080)] }), apps: APPS, files: { [`${M}/catalog.yaml`]: deployYaml('catalog', 'shop/catalog:3.1', 2, '          resources:\n            requests:\n              memory: 64Mi\n              cpu: 100m\n            limits:\n              memory: 128Mi\n') } }),
    goals: [
      { text: 'Both catalog Pods are ready', check: (w) => allReady(w, 'catalog', 2) },
      { text: 'A memory limit is still set, at 1Gi or less', check: (w) => { const m = dep(w, 'catalog')?.spec.template.spec.containers[0].resources?.limits?.memory; const v = parseFloat(m) * (/Gi$/.test(m) ? 1024 : 1); return /[MG]i?$/.test(m ?? '') && v <= 1024; } },
    ],
    hints: ['Logs that end abruptly suggest the process was killed. `kubectl describe pods` shows the last state.', 'Exit code 137 with reason OOMKilled means it went over its memory limit.', 'The app needs around 180Mi. `kubectl set resources deploy/catalog --limits=memory=384Mi --requests=memory=256Mi`'],
    solve: ['kubectl get pods', 'kubectl logs deploy/catalog', 'kubectl describe pods', 'kubectl set resources deploy/catalog --limits=memory=384Mi --requests=memory=256Mi', 'kubectl get pods'],
    debrief: 'The kernel killed the process, so the app had no chance to log anything. Set requests near real usage and limits with headroom. Make the same change in `catalog.yaml` too, or the next `kubectl apply` brings the outage back.',
  },
  {
    id: 'inc-endpoints', title: 'Healthy Pods, dead Service', level: 'intermediate', minutes: 10, topic: 'Kubernetes',
    pager: 'SEV-1. shop.example shows 503. All web Pods are Running and Ready. Someone "tidied up labels" this morning.',
    world: () => ({ cwd: M, k8s: newCluster({ manifests: [deployYaml('web', 'shop/web:1.1', 3).replace(/app: web/g, 'app: storefront'), svcYaml('web', 80, 8080), 'apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: shop\nspec:\n  rules:\n    - host: shop.example\n      http:\n        paths:\n          - path: /\n            pathType: Prefix\n            backend:\n              service:\n                name: web\n                port:\n                  number: 80\n'] }), apps: APPS }),
    goals: [
      { text: 'http://shop.example serves the storefront', check: (w) => /shop web/.test(get(w, 'http://shop.example')) },
      { text: 'All 3 web Pods sit behind the Service', check: (w) => { const s = w.k8s.objs['Service/default/web']; return !!s && endpoints(w, s).length === 3; } },
    ],
    hints: ['Follow the request: Ingress, then Service, then endpoints. `kubectl get endpoints web`', '`kubectl get svc web -o wide` shows the selector. `kubectl get pods --show-labels` shows the labels.', 'Change the Service selector to `app: storefront`: `kubectl patch svc web -p \'{"spec":{"selector":{"app":"storefront"}}}\'`'],
    solve: ['curl -i http://shop.example', 'kubectl get endpoints web', 'kubectl get pods --show-labels', 'kubectl get svc web -o wide', `kubectl patch svc web -p '{"spec":{"selector":{"app":"storefront"}}}'`, 'curl http://shop.example'],
    debrief: 'Labels are the wiring of Kubernetes. Renaming one is a breaking change for every selector that uses it. Alert when a Service has zero endpoints.',
  },
  {
    id: 'inc-pending', title: 'Pods stuck in Pending', level: 'intermediate', minutes: 12, topic: 'Kubernetes',
    pager: 'SEV-2. We scaled web to 6 for the sale and only some Pods started. The cluster has two nodes and should have plenty of room. The node maintenance finished yesterday.',
    world: () => ({ k8s: newCluster({ nodes: [{ name: 'node-a', cpu: 2000, mem: 4096 }, { name: 'node-b', cpu: 2000, mem: 4096, cordoned: true }], manifests: [deployYaml('web', 'shop/web:1.1', 6, '          resources:\n            requests:\n              cpu: 500m\n              memory: 128Mi\n')] }), apps: APPS }),
    goals: [
      { text: 'All 6 web Pods are ready', check: (w) => allReady(w, 'web', 6) },
      { text: 'Pods run on both nodes', check: (w) => new Set(pods(w, 'web').filter((p) => p.ready).map((p) => p.node)).size === 2 },
      { text: 'Each Pod still requests at least 250m of CPU', check: (w) => { const c = dep(w, 'web')?.spec.template.spec.containers[0].resources?.requests?.cpu; return (String(c).endsWith('m') ? parseFloat(c) : parseFloat(c) * 1000) >= 250; } },
    ],
    hints: ['The scheduler says exactly what is wrong: `kubectl describe pods`, or `kubectl get events`.', '"1 Insufficient cpu, 1 node(s) were unschedulable". Look at `kubectl get nodes`.', 'node-b was left cordoned after maintenance. `kubectl uncordon node-b`'],
    solve: ['kubectl get pods -o wide', 'kubectl get events', 'kubectl get nodes', 'kubectl uncordon node-b', 'kubectl get pods -o wide'],
    debrief: 'The maintenance runbook drained the node but never uncordoned it. The cluster ran on half its capacity for a day, and nobody noticed until it was needed. Alert on nodes that stay cordoned for more than an hour.',
  },
  {
    id: 'inc-probe', title: 'The app that never finishes booting', level: 'advanced', minutes: 14, topic: 'Kubernetes',
    pager: 'SEV-2. Reports has been restarting since the data doubled. Every time it is nearly up, it dies. The team swears that the app is fine if you leave it alone.',
    world: () => ({ cwd: M, k8s: newCluster({ manifests: [deployYaml('reports', 'shop/reports:1.4', 1, '          livenessProbe:\n            httpGet:\n              path: /healthz\n              port: 8080\n            periodSeconds: 5\n            failureThreshold: 3\n')] }), apps: APPS, files: { [`${M}/reports.yaml`]: deployYaml('reports', 'shop/reports:1.4', 1, '          livenessProbe:\n            httpGet:\n              path: /healthz\n              port: 8080\n            periodSeconds: 5\n            failureThreshold: 3\n') } }),
    goals: [
      { text: 'The reports Pod is ready', check: (w) => allReady(w, 'reports', 1) },
      { text: 'A liveness probe on /healthz is still in place', check: (w) => dep(w, 'reports')?.spec.template.spec.containers[0].livenessProbe?.httpGet?.path === '/healthz' },
    ],
    hints: ['`kubectl logs deploy/reports` and `kubectl describe pods` together tell the story: a slow start and an impatient probe.', 'The probe gives up after 5s × 3 failures = 15s. The app needs about 45s.', 'Best fix: add a `startupProbe` with the same httpGet, `periodSeconds: 5` and `failureThreshold: 20`. Liveness only begins once it passes.'],
    solve: ['kubectl get pods', 'kubectl logs deploy/reports', 'kubectl describe pods', { edit: `${M}/reports.yaml`, content: deployYaml('reports', 'shop/reports:1.4', 1, '          startupProbe:\n            httpGet:\n              path: /healthz\n              port: 8080\n            periodSeconds: 5\n            failureThreshold: 20\n          livenessProbe:\n            httpGet:\n              path: /healthz\n              port: 8080\n            periodSeconds: 5\n            failureThreshold: 3\n') }, 'kubectl apply -f reports.yaml', 'kubectl get pods'],
    debrief: 'The health check caused the outage. A liveness probe should only restart an app that cannot recover by itself. A startup probe covers slow boots and keeps liveness strict afterwards. A long `initialDelaySeconds` also works, but it delays detection on every restart.',
  },
  {
    id: 'inc-pipeline', title: 'The release is blocked', level: 'intermediate', minutes: 12, topic: 'CI/CD',
    pager: 'SEV-3. An urgent fix is waiting and the pipeline has been red all morning. Every fix reveals another failure. Get a green run on main that publishes the image. Skipping the tests is not an option.',
    world: () => ({ cwd: REPO }),
    setup: (w) => {
      const wf = 'name: release\non:\n  push:\n    branches: [main]\n\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci\n      - run: npm test\n\n  publish:\n    needs: test\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo "${{ secrets.REGISTRY_TOKEN }}" | docker login registry.example -u ci --password-stdin\n      - run: docker build -t registry.example/cart:${{ github.sha }} .\n      - run: docker push registry.example/cart:${{ github.sha }}\n';
      seedRepo(w, REPO, [{ msg: 'Add cart', files: { ...cartFiles, 'src/cart.js': 'export const total = (price, discount) => price - price * discont;\n', Dockerfile: 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nCMD ["node", "server.js"]\n', 'server.js': 'listen(3000);\n', '.github/workflows/release.yml': wf } }], { url: URL });
      w.onPush(URL, 'main', w.remotes[URL].heads.main, w.remotes[URL].objects[w.remotes[URL].heads.main]);
      w.ci.secrets = {};
    },
    goals: [
      { text: 'The latest run on main is green', check: (w) => w.ci.runs[0]?.branch === 'main' && w.ci.runs[0].status === 'success' },
      { text: 'The image for that commit is in the registry', check: (w) => !!w.docker.registry[`registry.example/cart:${w.remotes[URL].heads.main}`] },
      { text: 'Both tests still run and pass in the pipeline', check: (w) => !!w.ci.runs[0]?.jobs.some((j) => j.steps.some((s) => /# pass 2/.test(s.log))) },
    ],
    hints: ['Start with `gh run view --log-failed`. Fix one failure at a time, and reproduce it locally with `npm test`.', 'The publish job runs on a different machine from the test job. What does it need first? Which secret does it use?', 'Fix the typo in `src/cart.js`, add `- uses: actions/checkout@v4` to `publish`, and run `gh secret set REGISTRY_TOKEN --body practice`.'],
    solve: ['gh run view --log-failed', "sed -i 's/discont;/discount;/' src/cart.js", 'npm test', 'gh secret set REGISTRY_TOKEN --body practice', { edit: `${REPO}/.github/workflows/release.yml`, content: 'name: release\non:\n  push:\n    branches: [main]\n\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci\n      - run: npm test\n\n  publish:\n    needs: test\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: echo "${{ secrets.REGISTRY_TOKEN }}" | docker login registry.example -u ci --password-stdin\n      - run: docker build -t registry.example/cart:${{ github.sha }} .\n      - run: docker push registry.example/cart:${{ github.sha }}\n' }, 'git commit -am "Repair the release pipeline"', 'git push', 'gh run view'],
    debrief: 'Three faults stood in a row, and each one hid the next. Reproducing failures locally and reading the whole workflow before pushing saves many slow round trips.',
  },
  {
    id: 'inc-drift', title: 'The security group nobody changed', level: 'advanced', minutes: 15, topic: 'Terraform',
    pager: 'SEV-1. A scan found SSH open to the whole internet on the web security group. The code does not say that. Terraform will not even plan: the state is locked by a CI job that crashed three hours ago.',
    world: () => ({ cwd: TF, files: { [`${TF}/provider.tf`]: PROVIDER, [`${TF}/main.tf`]: 'resource "aws_security_group" "web" {\n  name = "web"\n\n  ingress {\n    from_port   = 443\n    to_port     = 443\n    protocol    = "tcp"\n    cidr_blocks = ["0.0.0.0/0"]\n  }\n}\n\nresource "aws_instance" "web" {\n  ami                    = "ami-0f1e2d3c"\n  instance_type          = "t3.small"\n  vpc_security_group_ids = [aws_security_group.web.id]\n}\n' } }),
    setup: (w) => {
      w.exec('terraform init'); w.exec('terraform apply -auto-approve'); w.seen = [];
      const sg = Object.values(w.cloud).find((x) => x.type === 'aws_security_group');
      sg.attrs.ingress.push({ from_port: 22, to_port: 22, protocol: 'tcp', cidr_blocks: ['0.0.0.0/0'] });
      w.tf[TF].lock = { id: '9f2c61d0-ci', op: 'OperationTypeApply', who: 'ci-runner@build-114 (job cancelled 06:02)', created: '2027-01-04 06:01:47 UTC' };
      w.instance = Object.keys(w.cloud).find((k) => k.startsWith('i-'));
    },
    goals: [
      { text: 'SSH is no longer open to 0.0.0.0/0', check: (w) => !Object.values(w.cloud).some((x) => x.type === 'aws_security_group' && x.attrs.ingress?.some((i) => i.from_port <= 22 && i.to_port >= 22 && i.cidr_blocks?.includes('0.0.0.0/0'))) },
      { text: 'HTTPS on 443 still works', check: (w) => Object.values(w.cloud).some((x) => x.type === 'aws_security_group' && x.attrs.ingress?.some((i) => i.from_port === 443)) },
      { text: 'The web instance was not replaced', check: (w) => !!w.cloud[w.instance] },
      { text: 'Terraform plans cleanly with no changes', check: (w) => !w.tf[TF].lock && settled(w) },
    ],
    hints: ['Run `terraform plan` and read the lock details. Is the process that holds the lock still alive?', 'The job was cancelled, so the lock is stale: `terraform force-unlock 9f2c61d0-ci`.', 'The plan now shows the manual change. Applying puts the code back in charge.'],
    solve: ['aws ec2 describe-security-groups', 'terraform plan', 'terraform force-unlock 9f2c61d0-ci', 'terraform plan', 'terraform apply', 'yes', 'terraform plan'],
    debrief: 'Someone opened port 22 in the console while debugging and forgot about it. Force-unlock only when you are sure that the owner is dead, because two writers can corrupt the state. A scheduled `terraform plan -detailed-exitcode` finds drift before a scanner does.',
  },
  {
    id: 'inc-release', title: 'Checkout is losing orders', level: 'advanced', minutes: 16, topic: 'Monitoring',
    pager: 'SEV-1. HighErrorRatio is firing for checkout. A release went out at 08:30, half the Pods run the new version, and all of them are Ready. Use the metrics to prove which version is at fault, then stop the damage.',
    world: () => ({ services: { prometheus: promService() }, k8s: newCluster({ manifests: [deployYaml('checkout', 'shop/checkout:7.1', 4)] }), apps: APPS, metrics: httpMetrics([{ service: 'checkout', version: '7.1', ok: 24.9, err: 0.1 }, { service: 'checkout', version: '7.2', ok: 15, err: 10 }, { service: 'web', version: '1.1', ok: 120, err: 0.2 }]) }),
    setup: (w) => { w.exec('kubectl set image deploy/checkout checkout=shop/checkout:7.2'); w.seen = []; },
    goals: [
      { text: 'You have shown the error ratio split by version', check: (w) => w.seen.some((s) => /version="7\.2"[^\n]*=> 0\.4(\s|$)/m.test(s) && /version="7\.1"[^\n]*=> 0\.004/.test(s) || (/"version":"7\.2"[^{]*"0\.4"/.test(s) && /"version":"7\.1"[^{]*"0\.004"/.test(s))) },
      { text: 'Checkout runs version 7.1 on 4 ready Pods', check: (w) => allReady(w, 'checkout', 4) && dep(w, 'checkout').spec.template.spec.containers[0].image === 'shop/checkout:7.1' },
    ],
    hints: ['`metrics` lists what you can query. The request counter has a `version` label.', "`promtool query instant http://localhost:9090 'sum by (version) (rate(http_requests_total{service=\"checkout\",status=\"500\"}[5m])) / sum by (version) (rate(http_requests_total{service=\"checkout\"}[5m]))'`", 'Mitigate first and debug later: `kubectl rollout undo deploy/checkout`.'],
    solve: ['metrics', "promtool query instant http://localhost:9090 'sum by (version) (rate(http_requests_total{service=\"checkout\",status=\"500\"}[5m])) / sum by (version) (rate(http_requests_total{service=\"checkout\"}[5m]))'", 'kubectl logs deploy/checkout', 'kubectl rollout undo deploy/checkout', 'kubectl rollout status deploy/checkout'],
    debrief: 'Version 7.2 failed 40% of its requests while passing its readiness probe. Ready means able to serve, not correct. Label metrics with the version, and let the rollout pause itself when the new version has a worse error ratio. That is a canary release.',
  },
];
