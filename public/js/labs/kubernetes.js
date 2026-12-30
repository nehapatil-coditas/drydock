// Kubernetes labs in which the learner writes the YAML, most of it from an empty file.
// shape: the pattern to follow, shown under the task. It never is the solution itself.
import { endpoints, newCluster } from '../sim/k8s.js';
import { APPS } from './containers.js';

const M = '/home/dev/manifests';
const file = (w, name) => w.fs.get(`${M}/${name}`)?.c ?? '';
const all = (w) => Object.keys(w.fs.nodes).filter((f) => f.startsWith(`${M}/`)).map((f) => w.fs.get(f).c ?? '').join('\n---\n');
const obj = (w, kind, name, ns = 'default') => w.k8s.objs[`${kind}/${ns}/${name}`];
const pod = (w, name) => w.k8s.pods.find((p) => p.name === name && p.ns === 'default');
const pods = (w, d, ns = 'default') => w.k8s.pods.filter((p) => p.deploy === d && p.ns === ns);
const ready = (w, d, n, ns) => { const p = pods(w, d, ns); return p.length === n && p.every((x) => x.ready); };
const first = (w, d, ns) => obj(w, 'Deployment', d, ns)?.spec.template.spec.containers[0];
const roomy = (w) => { const r = first(w, 'web').resources; return r?.limits?.memory === '128Mi' && r.requests?.memory === '64Mi' && ready(w, 'web', 2); };
const reaches = (w, name, n, ns) => { const s = obj(w, 'Service', name, ns); return !!s && endpoints(w, s).length === n; };
const page = (w, url) => { const r = w.http(url); return r.code === 200 ? r.body : ''; };
const world = (files = {}, manifests = []) => () => ({ cwd: M, k8s: newCluster({ manifests }), apps: APPS, files: { [M]: null, ...Object.fromEntries(Object.entries(files).map(([a, b]) => [`${M}/${a}`, b])) } });
const edit = (name, content) => ({ edit: `${M}/${name}`, content });
const indent = (n, s) => s.replace(/^(?=.)/gm, ' '.repeat(n));

// more: fields of the container. below: fields of the Pod, next to containers.
const deployment = (name, image, replicas, { more = '', below = '', ns = '' } = {}) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}
${ns && `  namespace: ${ns}\n`}spec:
  replicas: ${replicas}
  selector:
    matchLabels:
      app: ${name}
  template:
    metadata:
      labels:
        app: ${name}
    spec:
      containers:
        - name: ${name}
          image: ${image}
${indent(10, more)}${indent(6, below)}`;
const service = (name, port, target, ns = '') => `apiVersion: v1
kind: Service
metadata:
  name: ${name}
${ns && `  namespace: ${ns}\n`}spec:
  selector:
    app: ${name}
  ports:
    - port: ${port}
      targetPort: ${target}
`;
const join = (...x) => x.join('---\n');
const ASK = 'kubectl run probe --rm -it --image=busybox:1.36 -- wget -qO- http://web';

// ---- the files of the labs --------------------------------------------------------------------

const podFile = ({ label, port } = {}) => `apiVersion: v1
kind: Pod
metadata:
  name: hello
${label ? '  labels:\n    app: hello\n' : ''}spec:
  containers:
    - name: web
      image: nginx:1.27
${port ? '      ports:\n        - containerPort: 80\n' : ''}`;

const PORT = 'ports:\n  - containerPort: 8080\n';
const web = (image) => join(deployment('web', image, 3, { more: PORT }), service('web', 80, 8080));

const right = deployment('orders', 'shop/web:1.0', 2, { more: PORT });
const wrong = [
  right.replace('kind: Deployment', 'kind: deployment').replace('  replicas: 2', '  replica: 2').replace('      app: orders\n  template', '      app: order\n  template').replace('shop/web:1.0', 'shop/web:1.O').replace('kind: deployment', 'kind:deployment'),
];
wrong.push(wrong[0].replace('kind:deployment', 'kind: deployment'));
wrong.push(wrong[1].replace('kind: deployment', 'kind: Deployment'));
wrong.push(wrong[2].replace('replica:', 'replicas:'));
wrong.push(wrong[3].replace('app: order\n', 'app: orders\n'));

const READY = 'readinessProbe:\n  httpGet:\n    path: /healthz\n    port: 8080\n';
const LIVE = 'livenessProbe:\n  httpGet:\n    path: /healthz\n    port: 8080\n  periodSeconds: 20\n';
const size = (limit) => `resources:\n  requests:\n    cpu: 100m\n    memory: 64Mi\n  limits:\n    memory: ${limit}\n`;
const health = (more) => deployment('web', 'shop/web:1.0', 2, { more: PORT + more });

const path = (p, name, port) => `          - path: ${p}\n            pathType: Prefix\n            backend:\n              service:\n                name: ${name}\n                port:\n                  number: ${port}\n`;
const ingress = (host, paths, ns = '') => `apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: shop
${ns && `  namespace: ${ns}\n`}spec:
  rules:
    - host: ${host}
      http:
        paths:
${indent(0, paths)}`;

const job = (name, command, extra = '') => `apiVersion: batch/v1
kind: Job
metadata:
  name: ${name}
spec:
${extra}  template:
    spec:
      restartPolicy: Never
      containers:
        - name: ${name}
          image: busybox:1.36
          command: ${command}
`;
const cron = `apiVersion: batch/v1
kind: CronJob
metadata:
  name: report
spec:
  schedule: "*/5 * * * *"
  jobTemplate:
    spec:
      template:
        spec:
          restartPolicy: Never
          containers:
            - name: report
              image: busybox:1.36
              command: ["echo", "42 orders today"]
`;

const NAP = 'command: ["sleep", "infinity"]\n';
const claim = `apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: notes
spec:
  accessModes:
    - ReadWriteOnce
  resources:
    requests:
      storage: 1Gi
`;
const notes = deployment('notes', 'busybox:1.36', 1, { more: NAP });
const notesDisk = deployment('notes', 'busybox:1.36', 1, { more: `${NAP}volumeMounts:\n  - name: disk\n    mountPath: /data\n`, below: 'volumes:\n  - name: disk\n    persistentVolumeClaim:\n      claimName: notes\n' });

const settings = 'apiVersion: v1\nkind: Namespace\nmetadata:\n  name: shop\n---\napiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: api-settings\n  namespace: shop\ndata:\n  DB_HOST: orders-db\n---\napiVersion: v1\nkind: Secret\nmetadata:\n  name: api-secret\n  namespace: shop\nstringData:\n  DB_PASSWORD: practice\n';
const FROM = 'envFrom:\n  - configMapRef:\n      name: api-settings\n  - secretRef:\n      name: api-secret\n';
const shopApi = join(deployment('api', 'shop/api:2.0', 2, { ns: 'shop', more: PORT + FROM }), service('api', 80, 8080, 'shop'));
const shopWeb = join(deployment('web', 'shop/web:1.1', 2, { ns: 'shop', more: PORT + READY }), service('web', 80, 8080, 'shop'));

// ---- the labs ---------------------------------------------------------------------------------

const labs = [
  {
    id: 'k8s-yaml', title: 'Write your first YAML file', level: 'beginner', minutes: 14,
    intro: ['In real teams nearly everything in Kubernetes is written in YAML files. You start with an empty folder and write one, line by line.', 'YAML shows what belongs to what with spaces at the start of a line. Use two spaces for each level, and never the Tab key.'],
    world: world(),
    steps: [
      { do: 'Create `pod.yaml`. It describes a Pod named `hello` with one container named `web` and the image `nginx:1.27`. Then let kubectl read the file without creating anything.', shape: 'apiVersion: v1\nkind: KIND\nmetadata:\n  name: NAME\nspec:\n  containers:\n    - name: CONTAINER\n      image: IMAGE', hint: 'Copy the pattern into `edit pod.yaml`. KIND is `Pod`, with a capital P. Then run `kubectl apply --dry-run=client -f pod.yaml`.', solve: [edit('pod.yaml', podFile()), 'kubectl apply --dry-run=client -f pod.yaml'], check: (w) => /kind: *Pod/.test(file(w, 'pod.yaml')) && w.saw(/pod\/hello \w+ \((server )?dry run\)/), note: 'Every object has these four parts: `apiVersion`, `kind`, `metadata` and `spec`. The dash means that `containers` is a list, and this is its first item.' },
      { do: 'Now send it to the cluster, and look at the Pod.', hint: '`kubectl apply -f pod.yaml`, then `kubectl get pods`', solve: ['kubectl apply -f pod.yaml', 'kubectl get pods'], check: (w) => !!pod(w, 'hello')?.ready && w.saw(/hello\s+1\/1\s+Running|Status:\s+Running/), note: '`1/1` means: one container, and it is ready.' },
      { do: 'Give the Pod the label `app: hello` in the file, and apply the file again. Then find the Pod by its label.', shape: 'metadata:\n  name: hello\n  labels:\n    KEY: VALUE', hint: '`labels:` stands exactly below `name:`, and the label is two spaces deeper. Then `kubectl apply -f pod.yaml` and `kubectl get pods -l app=hello`.', solve: [edit('pod.yaml', podFile({ label: true })), 'kubectl apply -f pod.yaml', 'kubectl get pods -l app=hello'], check: (w) => pod(w, 'hello')?.labels.app === 'hello', note: 'It said `configured`, not `created`. You always send the whole file, and Kubernetes works out what is different.' },
      { do: 'Next you want to write down the port of the container. You do not know how the field is called. Ask the cluster which fields a container port has.', hint: 'Write the path to it with dots: `kubectl explain pod.spec.containers.ports`', solve: ['kubectl explain pod.spec.containers.ports'], check: (w) => w.saw(/containerPort(\t| )<integer>/), note: '`-required-` marks the fields that you must write. `kubectl explain` knows every field of every kind.' },
      { do: 'Add the port 80 to the container and apply the file. Kubernetes refuses. Read why, then delete the Pod and create it again from the file.', shape: '    - name: web\n      image: nginx:1.27\n      ports:\n        - containerPort: NUMBER', hint: '`ports:` stands below `image:`. After the error: `kubectl delete -f pod.yaml`, then `kubectl apply -f pod.yaml`.', solve: [edit('pod.yaml', podFile({ label: true, port: true })), 'kubectl apply -f pod.yaml', 'kubectl delete -f pod.yaml', 'kubectl apply -f pod.yaml'], check: (w) => !!pod(w, 'hello')?.ready && pod(w, 'hello').spec.containers[0].ports?.[0].containerPort === 80, note: 'Most of a Pod cannot be changed once it runs. That is why people rarely write Pods. They write a Deployment, which replaces the Pods for them. That comes next.' },
    ],
  },
  {
    id: 'k8s-write', title: 'Write a Deployment and a Service', level: 'beginner', minutes: 16,
    intro: ['This pair is what you will write most often: a Deployment that runs copies of an app, and a Service that gives them one address.', 'You do not have to start from nothing. kubectl can write the first version of a file for you, and you finish it.'],
    world: world(),
    steps: [
      { do: 'Let kubectl write a Deployment named `web` with the image `shop/web:1.0` into the file `web.yaml`, without creating it. Then read the file.', shape: 'kubectl create deployment NAME --image=IMAGE --dry-run=client -o yaml > FILE', hint: '`kubectl create deployment web --image=shop/web:1.0 --dry-run=client -o yaml > web.yaml`, then `cat web.yaml`', solve: ['kubectl create deployment web --image=shop/web:1.0 --dry-run=client -o yaml > web.yaml', 'cat web.yaml'], check: (w) => /kind: Deployment/.test(file(w, 'web.yaml')) && w.saw(/matchLabels/), note: '`app: web` is there three times. The one under `selector` and the one under `template` must be the same, because that is how the Deployment finds its Pods.' },
      { do: 'In the file, ask for 3 replicas and add the container port 8080. Then apply it.', shape: '      containers:\n      - image: shop/web:1.0\n        name: web\n        ports:\n        - containerPort: NUMBER', hint: 'Change `replicas: 1` to `replicas: 3`. `ports:` goes below `name: web`, with the same number of spaces. Then `kubectl apply -f web.yaml`.', solve: [edit('web.yaml', deployment('web', 'shop/web:1.0', 3, { more: PORT })), 'kubectl apply -f web.yaml', 'kubectl get pods'], check: (w) => ready(w, 'web', 3) && first(w, 'web').ports?.[0].containerPort === 8080, note: 'Everything under `template` describes one Pod. It has its own `metadata` and `spec`, exactly like the Pod file that you wrote before.' },
      { do: 'Add a second object to the same file: a Service named `web`, which takes requests on port 80 and passes them on to port 8080 of the Pods. Apply the file and check that the Service has found 3 Pods.', shape: '---\napiVersion: v1\nkind: Service\nmetadata:\n  name: NAME\nspec:\n  selector:\n    KEY: VALUE\n  ports:\n    - port: PORT\n      targetPort: PORT', hint: 'Three dashes on their own line start a new object. The selector is the label of the Pods, `app: web`. Then `kubectl apply -f web.yaml` and `kubectl get endpoints web`.', solve: [edit('web.yaml', web('shop/web:1.0')), 'kubectl apply -f web.yaml', 'kubectl get endpoints web'], check: (w) => reaches(w, 'web', 3) && obj(w, 'Service', 'web').spec.ports[0].port === 80 && w.saw(/(web|Endpoints:)\s+10\.\S+:8080|web-\w+\s+IPv4\s+8080\s+10\./), note: 'The Deployment said `unchanged` and the Service said `created`. You can send a file as often as you like.' },
      { do: 'Ask the Service for its page from inside the cluster.', hint: `\`${ASK}\``, solve: [ASK], check: (w) => w.saw(/shop web 1\.0/), note: 'The name `web` is the name of your Service. Kubernetes has a DNS server that knows it.' },
      { do: 'Release version 1.1 by changing the image in the file. Look at the difference before you apply it.', hint: 'Change `shop/web:1.0` to `shop/web:1.1`. Then `kubectl diff -f web.yaml` and `kubectl apply -f web.yaml`.', solve: ['sed -i "s/web:1.0/web:1.1/" web.yaml', 'kubectl diff -f web.yaml', 'kubectl apply -f web.yaml', 'kubectl rollout status deploy/web'], check: (w) => first(w, 'web')?.image === 'shop/web:1.1' && ready(w, 'web', 3), note: 'This is daily work in a team: change the file, look at the difference, apply. With the file in Git, everybody can see who changed what.' },
    ],
  },
  {
    id: 'k8s-fix', title: 'Read the error, fix the file', level: 'beginner', minutes: 14,
    intro: ['A colleague has written `orders.yaml` in a hurry. It has five mistakes, and Kubernetes shows you them one after the other.', 'Everyone makes these mistakes. The messages look long, but each contains the one word that helps you.'],
    world: world({ 'orders.yaml': wrong[0] }),
    steps: [
      { do: 'Apply `orders.yaml`. The message names a line. Fix what is wrong there, or one line above it.', hint: 'YAML needs a space after the colon, and in line 2 it is missing. Open the file with `edit orders.yaml`.', solve: ['kubectl apply -f orders.yaml', edit('orders.yaml', wrong[1])], check: (w) => /^kind: +["']?\w/m.test(file(w, 'orders.yaml')), note: '`error converting YAML to JSON` means that the text itself cannot be read. Kubernetes has not looked at the content yet.' },
      { do: 'Apply it again. Now the text can be read, but Kubernetes does not know what you want.', hint: '`no matches for kind "deployment"`: a kind starts with a capital letter, `Deployment`.', solve: ['kubectl apply -f orders.yaml', edit('orders.yaml', wrong[2])], check: (w) => /^kind: +["']?Deployment\b/m.test(file(w, 'orders.yaml')), note: 'You see the same message when `apiVersion` does not belong to the kind. `kubectl api-resources` lists the right pairs.' },
      { do: 'Apply it again. This time a field has the wrong name.', hint: '`unknown field "spec.replica"`: the field is called `replicas`.', solve: ['kubectl apply -f orders.yaml', edit('orders.yaml', wrong[3])], check: (w) => /^ +["']?replicas\b/m.test(file(w, 'orders.yaml')), note: 'The message gives the whole path to the field. The same message comes when a field is right but stands at the wrong depth.' },
      { do: 'Apply it again. All words are right now, but two parts do not fit together.', hint: '`selector` does not match template `labels`. Compare `app: order` with `app: orders`.', solve: ['kubectl apply -f orders.yaml', edit('orders.yaml', wrong[4]), 'kubectl apply -f orders.yaml'], check: (w) => !!obj(w, 'Deployment', 'orders'), note: 'Finally `created`. But that only means that the cluster has accepted your wish.' },
      { do: 'See whether the Pods really run. Find the reason, fix the file and apply it.', hint: '`kubectl get pods`, then `kubectl describe pods`. The tag of the image ends with the letter O instead of a zero.', solve: ['kubectl get pods', 'kubectl describe pods', edit('orders.yaml', right), 'kubectl apply -f orders.yaml', 'kubectl get pods'], check: (w) => ready(w, 'orders', 2), note: 'An order that works every time: is the text readable, are the words known, do the parts fit together, and do the Pods run?' },
    ],
  },
  {
    id: 'k8s-health', title: 'Health checks and resources', level: 'intermediate', minutes: 16,
    intro: ['Kubernetes can restart an app that hangs, and keep visitors away from one that is not ready. But you have to tell it how to check.', 'You also say how much each container needs. Without that, one greedy app can take the memory of all the others.'],
    world: world({ 'web.yaml': health('') }, [health('')]),
    steps: [
      { do: 'Add a readiness check to the container in `web.yaml`. It asks for `/healthz` on port 8080. Apply it and find the line `Readiness` in the description of the Pods.', shape: '          readinessProbe:\n            httpGet:\n              path: PATH\n              port: NUMBER', hint: '`readinessProbe:` stands at the same depth as `image:`. Then `kubectl apply -f web.yaml` and `kubectl describe pods`.', solve: [edit('web.yaml', health(READY)), 'kubectl apply -f web.yaml', 'kubectl describe pods'], check: (w) => first(w, 'web').readinessProbe?.httpGet?.path === '/healthz' && ready(w, 'web', 2) && w.saw(/Readiness: +http-get/), note: 'If this check fails, the Pod keeps running but gets no requests. In a release, the old Pods stay until the new ones answer.' },
      { do: 'Add a liveness check on the same address, every 20 seconds.', shape: '          livenessProbe:\n            httpGet:\n              path: PATH\n              port: NUMBER\n            periodSeconds: SECONDS', hint: 'Copy the block of the readiness check, change its name, and add `periodSeconds: 20` at the depth of `httpGet:`.', solve: [edit('web.yaml', health(READY + LIVE)), 'kubectl apply -f web.yaml'], check: (w) => first(w, 'web').livenessProbe?.httpGet?.path === '/healthz' && first(w, 'web').livenessProbe.periodSeconds === 20 && ready(w, 'web', 2), note: 'If this one fails three times, the container is restarted. Never let it check the database: if that is down, restarting your app does not help.' },
      { do: 'Say what the container needs: requests of `100m` CPU and `64Mi` memory. Set the memory limit to `32Mi`, apply, and see how Kubernetes refuses.', shape: '          resources:\n            requests:\n              cpu: AMOUNT\n              memory: AMOUNT\n            limits:\n              memory: AMOUNT', hint: '`resources:` stands at the depth of `image:`. A limit below the request makes no sense, and the message says so.', solve: [edit('web.yaml', health(READY + LIVE + size('32Mi'))), 'kubectl apply -f web.yaml'], check: (w) => w.saw(/must be less than or equal to memory limit/) || roomy(w), note: '`100m` is a tenth of a CPU core. `64Mi` is 64 mebibytes. The request is what the node keeps free for you. The limit is the most you can have.' },
      { do: 'Lower the memory request to `16Mi`, so that the file is accepted. Then look at the Pods.', hint: 'Only change the memory under `requests`. Then `kubectl apply -f web.yaml` and `kubectl get pods`. The reason of the crash is in `kubectl describe pods`, under `Last State`.', solve: [edit('web.yaml', health(READY + LIVE + size('32Mi').replace('64Mi', '16Mi'))), 'kubectl apply -f web.yaml', 'kubectl get pods', 'kubectl describe pods'], check: (w) => w.saw(/OOMKilled/) || roomy(w), note: '`OOMKilled`: the app needs about 60 MiB, went over its limit, and was stopped. The old Pods are still there and serve the visitors.' },
      { do: 'Give it a request of `64Mi` and a limit of `128Mi`, and check that all Pods are ready.', hint: 'Change both numbers and apply. `kubectl rollout status deploy/web` waits for the end.', solve: [edit('web.yaml', health(READY + LIVE + size('128Mi'))), 'kubectl apply -f web.yaml', 'kubectl rollout status deploy/web'], check: roomy, note: 'Measure your app first, then set the limit clearly above what it uses.' },
    ],
  },
  {
    id: 'k8s-ingress', title: 'Open the app to the world', level: 'intermediate', minutes: 14,
    intro: ['A Service is only reachable inside the cluster. An Ingress is the front door: it takes requests from outside and sends each one to the right Service, by name and path.', 'The cluster already has an ingress controller, the program that does the work. The name `shop.test` already points to it.'],
    world: world({}, [deployment('web', 'shop/web:1.0', 2), service('web', 80, 8080), deployment('payments', 'shop/payments:1.0', 2), service('payments', 8000, 8080)]),
    steps: [
      { do: 'See which Services there are, and on which ports.', hint: '`kubectl get services`', solve: ['kubectl get services'], check: (w) => w.saw(/payments\s+ClusterIP[^\n]*8000\/TCP|Name:\s+payments[\s\S]*Port:[^\n]*8000\/TCP/), note: 'You need the name and the first port of each Service. The Ingress does not care about the ports of the Pods.' },
      { do: 'Write `ingress.yaml`: an Ingress named `shop` that sends everything for the host `shop.test` to the Service `web`. Apply it and open the page.', shape: 'apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: NAME\nspec:\n  rules:\n    - host: HOST\n      http:\n        paths:\n          - path: /\n            pathType: Prefix\n            backend:\n              service:\n                name: SERVICE\n                port:\n                  number: PORT', hint: 'SERVICE is `web` and PORT is `80`. Then `kubectl apply -f ingress.yaml` and `curl http://shop.test/`.', solve: [edit('ingress.yaml', ingress('shop.test', path('/', 'web', 80))), 'kubectl apply -f ingress.yaml', 'curl http://shop.test/'], check: (w) => !!obj(w, 'Ingress', 'shop') && /shop web/.test(page(w, 'http://shop.test/')) && w.saw(/shop web 1\.0/), note: '`Prefix` means: this path and everything below it. So `/` matches every address.' },
      { do: 'Send everything under `/pay` to the Service `payments`, and test both addresses.', shape: '          - path: PATH\n            pathType: Prefix\n            backend:\n              service:\n                name: SERVICE\n                port:\n                  number: PORT', hint: 'Add a second item under `paths:`. The port of `payments` is `8000`. Then `curl http://shop.test/pay`.', solve: [edit('ingress.yaml', ingress('shop.test', path('/', 'web', 80) + path('/pay', 'payments', 8000))), 'kubectl apply -f ingress.yaml', 'curl http://shop.test/', 'curl http://shop.test/pay'], check: (w) => /payments ok/.test(page(w, 'http://shop.test/pay')) && /shop web/.test(page(w, 'http://shop.test/')) && w.saw(/^payments ok/m), note: 'The longest path that fits wins, so the order in the file does not matter. One address, two apps.' },
      { do: 'See what visitors get when an app is gone: scale `payments` to 0 and open `/pay`. Then bring it back.', hint: '`kubectl scale deploy/payments --replicas=0`, `curl http://shop.test/pay`, then the same with 2.', solve: ['kubectl scale deploy/payments --replicas=0', 'curl http://shop.test/pay', 'kubectl scale deploy/payments --replicas=2', 'curl http://shop.test/pay'], check: (w) => w.saw(/503 Service (Temporarily )?Unavailable/) && ready(w, 'payments', 2), note: '`503` from the Ingress: the rule is right, but no Pod is ready behind the Service. `404` from the Ingress: no rule fits this address.' },
    ],
  },
  {
    id: 'k8s-jobs', title: 'Work that ends: Jobs and CronJobs', level: 'intermediate', minutes: 14,
    intro: ['A Deployment is for apps that never stop. A backup or a report starts, does its work and ends. For that there is the Job.', 'A CronJob starts a Job again and again, at the times you choose.'],
    world: world(),
    steps: [
      { do: 'Write `backup.yaml`: a Job named `backup` with the image `busybox:1.36` that prints `backup done`. Apply it, and read what it printed.', shape: 'apiVersion: batch/v1\nkind: Job\nmetadata:\n  name: NAME\nspec:\n  template:\n    spec:\n      restartPolicy: Never\n      containers:\n        - name: NAME\n          image: IMAGE\n          command: ["PROGRAM", "TEXT"]', hint: 'The command is `["echo", "backup done"]`. Then `kubectl apply -f backup.yaml` and `kubectl logs job/backup`.', solve: [edit('backup.yaml', job('backup', '["echo", "backup done"]')), 'kubectl apply -f backup.yaml', 'kubectl logs job/backup'], check: (w) => !!obj(w, 'Job', 'backup')?.status.done && w.saw(/^backup done$/m), note: '`restartPolicy` is required in a Job, because the usual value `Always` would start the finished work again.' },
      { do: 'Look at the Job and its Pod.', hint: '`kubectl get jobs`, then `kubectl get pods`', solve: ['kubectl get jobs', 'kubectl get pods'], check: (w) => w.saw(/backup\s+Complete\s+1\/1|1 Succeeded[\s\S]*Created pod: backup-/) && w.saw(/backup-\w+\s+0\/1\s+Completed|Status:\s+Succeeded/), note: '`0/1` and `Completed` is a good result here. The Pod stays, so that you can still read its logs.' },
      { do: 'Write `import.yaml`: a Job named `import` whose command fails, `["sh", "-c", "exit 1"]`, and that is tried again 2 times at most. Watch it fail.', shape: 'spec:\n  backoffLimit: NUMBER\n  template:\n    ...', hint: 'Copy the first file with `cp backup.yaml import.yaml`, then change the names and the command, and add `backoffLimit: 2`. It needs a moment: `sleep 120` lets two minutes pass, and `kubectl get jobs` shows the result.', solve: [edit('import.yaml', job('import', '["sh", "-c", "exit 1"]', '  backoffLimit: 2\n')), 'kubectl apply -f import.yaml', 'sleep 120', 'kubectl get jobs', 'kubectl describe job import'], check: (w) => !!obj(w, 'Job', 'import')?.status.dead && obj(w, 'Job', 'import').spec.backoffLimit === 2 && w.saw(/BackoffLimitExceeded|import\s+Failed|(import-\S+\s+0\/1\s+Error\s[\s\S]*){3}/), note: 'One first try and two more make three Pods. After that Kubernetes gives up and the Job is `Failed`. Somebody should get an alert.' },
      { do: 'Write `report.yaml`: a CronJob named `report` that prints `42 orders today` every 5 minutes. Apply it.', shape: 'apiVersion: batch/v1\nkind: CronJob\nmetadata:\n  name: NAME\nspec:\n  schedule: "*/MINUTES * * * *"\n  jobTemplate:\n    spec:\n      template:\n        spec:\n          (the same as in a Job)', hint: 'The schedule is `"*/5 * * * *"`, in quotes. The command is `["echo", "42 orders today"]`.', solve: [edit('report.yaml', cron), 'kubectl apply -f report.yaml', 'kubectl get cronjobs'], check: (w) => obj(w, 'CronJob', 'report')?.spec.schedule.replace(/^0\/5 |^0,5,10,15,20,25,30,35,40,45,50,55 /, '*/5 ') === '*/5 * * * *', note: 'Five fields: minute, hour, day of the month, month, day of the week. `0 3 * * *` is every night at 3.' },
      { do: 'Do not wait for the clock: start the report by hand, as a Job named `now`. Then read what it printed.', shape: 'kubectl create job NAME --from=cronjob/CRONJOB', hint: '`kubectl create job now --from=cronjob/report`, then `kubectl logs job/now`', solve: ['kubectl create job now --from=cronjob/report', 'kubectl logs job/now'], check: (w) => !!obj(w, 'Job', 'now')?.status.done && w.saw(/^42 orders today$/m), note: 'Always test a new CronJob this way. Otherwise you find out at 3 in the morning that it does not work.' },
    ],
  },
  {
    id: 'k8s-storage', title: 'Keep the data', level: 'intermediate', minutes: 14,
    intro: ['What an app writes into its container is gone when the Pod is replaced. First you see that happen.', 'Then you ask for a disk with a PersistentVolumeClaim, and connect it to the Pod.'],
    world: world({ 'notes.yaml': notes }, [notes]),
    steps: [
      { do: 'Write a line into `/data/todo.txt` inside the Pod of the Deployment `notes`. Then delete the Pod and look for the file in the new one.', hint: '`kubectl exec deploy/notes -- sh -c "mkdir -p /data; echo buy milk > /data/todo.txt"`, `kubectl delete pod -l app=notes`, `kubectl exec deploy/notes -- cat /data/todo.txt`', solve: ['kubectl exec deploy/notes -- sh -c "mkdir -p /data; echo buy milk > /data/todo.txt"', 'kubectl exec deploy/notes -- cat /data/todo.txt', 'kubectl delete pod -l app=notes', 'kubectl exec deploy/notes -- cat /data/todo.txt'], check: (w) => w.saw(REPLACED) && w.saw(/\/data\/[^\s:]+: No such file or directory/), note: 'A new Pod starts with a fresh copy of the image. Nothing of the old one is left.' },
      { do: 'Write `claim.yaml`: a PersistentVolumeClaim named `notes` that asks for `1Gi`. Apply it and check its status.', shape: 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: NAME\nspec:\n  accessModes:\n    - ReadWriteOnce\n  resources:\n    requests:\n      storage: SIZE', hint: '`kubectl apply -f claim.yaml`, then `kubectl get pvc`', solve: [edit('claim.yaml', claim), 'kubectl apply -f claim.yaml', 'kubectl get pvc'], check: (w) => !!obj(w, 'PersistentVolumeClaim', 'notes')?.pv && w.saw(/notes\s+Bound|Status:\s+Bound/), note: '`Bound`: the cluster has created a disk and given it to your claim. `ReadWriteOnce` means that one node at a time can use it.' },
      { do: 'Connect the claim to the Pod in `notes.yaml`, at the folder `/data`, and apply it.', shape: '      containers:\n        - name: notes\n          ...\n          volumeMounts:\n            - name: DISK\n              mountPath: FOLDER\n      volumes:\n        - name: DISK\n          persistentVolumeClaim:\n            claimName: CLAIM', hint: 'DISK is a name of your choice, the same in both places. FOLDER is `/data`, and CLAIM is `notes`. `volumes:` stands at the depth of `containers:`.', solve: [edit('notes.yaml', notesDisk), 'kubectl apply -f notes.yaml'], check: (w) => { const s = obj(w, 'Deployment', 'notes').spec.template.spec; const v = s.volumes?.find((x) => x.persistentVolumeClaim?.claimName === 'notes'); return !!v && s.containers[0].volumeMounts?.some((m) => m.name === v.name && /^\/data\/?$/.test(m.mountPath)) && ready(w, 'notes', 1); }, note: 'Two halves: `volumes` says which disk the Pod gets, and `volumeMounts` says in which folder the container sees it.' },
      { do: 'Do the test again: write the file, delete the Pod, and read the file in the new Pod.', hint: 'The same three commands as in the first step. This time you do not need `mkdir`.', solve: ['kubectl exec deploy/notes -- sh -c "echo buy milk > /data/todo.txt"', 'kubectl delete pod -l app=notes', 'kubectl exec deploy/notes -- cat /data/todo.txt'], check: (w) => { const c = obj(w, 'PersistentVolumeClaim', 'notes'); const p = pods(w, 'notes')[0]; const gone = REPLACED; const kept = Object.values(w.k8s.disks?.[c?.pv] ?? {}).filter((x) => typeof x === 'string' && x.trim()); return !!p?.ready && kept.some((t) => w.since(gone).some((s) => s.includes(t.trim()))) && w.seen.filter((x) => REPLACED.test(x)).length > 1; }, note: 'The disk was taken off the old Pod and put on the new one. For a real database, most teams use a managed one or a StatefulSet, and always make backups.' },
    ],
  },
  {
    id: 'k8s-app', title: 'Build a whole app from empty files', level: 'intermediate', minutes: 28,
    intro: ['Now you put it all together: a small shop with a web page, an API, settings, a password and a front door. The folder is empty.', 'All of it lives in its own namespace, `shop`. Look at your earlier files whenever you need them. Nobody writes this from memory.'],
    world: world(),
    steps: [
      { do: 'Write `settings.yaml` with three objects: the Namespace `shop`, a ConfigMap `api-settings` with `DB_HOST: orders-db`, and a Secret `api-secret` with `DB_PASSWORD: practice`. The last two are in the namespace `shop`. Apply the file.', shape: 'apiVersion: v1\nkind: Namespace\nmetadata:\n  name: NAME\n---\napiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: NAME\n  namespace: NAMESPACE\ndata:\n  KEY: VALUE\n---\napiVersion: v1\nkind: Secret\nmetadata:\n  name: NAME\n  namespace: NAMESPACE\nstringData:\n  KEY: VALUE', hint: 'With `stringData` you can write the password as it is. Under `data` it would have to be in base64. Then `kubectl apply -f settings.yaml`.', solve: [edit('settings.yaml', settings), 'kubectl apply -f settings.yaml'], check: (w) => obj(w, 'ConfigMap', 'api-settings', 'shop')?.data?.DB_HOST === 'orders-db' && obj(w, 'Secret', 'api-secret', 'shop')?.data?.DB_PASSWORD === btoa('practice'), note: 'The Namespace comes first, because the others need it. Do not put a file with a real password into Git.' },
      { do: 'Write `api.yaml`: a Deployment `api` with 2 replicas of `shop/api:2.0`, which gets all values from the ConfigMap and the Secret, and a Service `api` from port 80 to 8080. Both in the namespace `shop`.', shape: '          envFrom:\n            - configMapRef:\n                name: NAME\n            - secretRef:\n                name: NAME', hint: 'Start with `kubectl create deployment api --image=shop/api:2.0 --replicas=2 -n shop --dry-run=client -o yaml > api.yaml`. Check with `kubectl get pods -n shop`.', solve: [edit('api.yaml', shopApi), 'kubectl apply -f api.yaml', 'kubectl get pods -n shop'], check: (w) => ready(w, 'api', 2, 'shop') && reaches(w, 'api', 2, 'shop') && !!first(w, 'api', 'shop').envFrom, note: 'Forgot `-n shop`? Then kubectl looks into the namespace `default` and finds nothing. That happens to everyone.' },
      { do: 'Write `web.yaml`: a Deployment `web` with 2 replicas of `shop/web:1.1` and a readiness check on `/healthz`, port 8080. Add its Service from port 80 to 8080.', shape: 'Deployment  (as in api.yaml, without envFrom)\n  readinessProbe:\n    httpGet:\n      path: PATH\n      port: NUMBER\n---\nService', hint: 'Copy `api.yaml` with `cp api.yaml web.yaml` and replace each `api` with `web`. Mind the image, and remove `envFrom`.', solve: [edit('web.yaml', shopWeb), 'kubectl apply -f web.yaml', 'kubectl get all -n shop'], check: (w) => ready(w, 'web', 2, 'shop') && reaches(w, 'web', 2, 'shop') && first(w, 'web', 'shop').readinessProbe?.httpGet?.path === '/healthz', note: 'One file for each part of the app is easy to find your way around in.' },
      { do: 'Write `ingress.yaml`: an Ingress `shop` for the host `shop.test` that sends `/` to `web` and `/api` to `api`. Open both.', shape: 'spec:\n  rules:\n    - host: HOST\n      http:\n        paths:\n          - path: PATH\n            pathType: Prefix\n            backend:\n              service:\n                name: SERVICE\n                port:\n                  number: PORT', hint: 'It must be in the namespace `shop` too: an Ingress only finds Services next to it. Then `curl http://shop.test/` and `curl http://shop.test/api`.', solve: [edit('ingress.yaml', ingress('shop.test', path('/', 'web', 80) + path('/api', 'api', 80), 'shop')), 'kubectl apply -f ingress.yaml', 'curl http://shop.test/', 'curl http://shop.test/api'], check: (w) => /shop web 1\.1/.test(page(w, 'http://shop.test/')) && /orders api/.test(page(w, 'http://shop.test/api')), note: 'A visitor now goes through the Ingress, a Service and a Pod. You have written every piece of that way.' },
      { do: 'Prove that your files are complete: delete the whole namespace, and build everything again from the folder.', hint: '`kubectl delete namespace shop`. The files in a folder are applied in alphabetical order, so apply `settings.yaml` first, and then the folder: `kubectl apply -f .`', solve: ['kubectl delete namespace shop', 'kubectl apply -f settings.yaml', 'kubectl apply -f .', 'curl http://shop.test/api'], check: (w) => w.saw(/namespace "shop" deleted/) && ready(w, 'web', 2, 'shop') && ready(w, 'api', 2, 'shop') && /orders api/.test(page(w, 'http://shop.test/api')) && /kind: *Ingress/.test(all(w)), note: 'If you can build it again from files, you can also copy it, review it and repair it. That is the whole idea.' },
    ],
  },
];
const lab = (id) => labs.find((l) => l.id === id);
// The labs that were there before, with the new ones where they fit.
// Both of these give you a new Pod.
const REPLACED = /pod "notes-[\w-]+" deleted|deployment.apps\/notes restarted/;

export const withWriting = (old) => {
  const o = (id) => old.find((l) => l.id === id);
  return [o('k8s-deploy'), lab('k8s-yaml'), o('k8s-service'), lab('k8s-write'), lab('k8s-fix'), o('k8s-config'), lab('k8s-health'), o('k8s-rollout'), lab('k8s-ingress'), lab('k8s-jobs'), lab('k8s-storage'), o('k8s-netpol'), lab('k8s-app')];
};
