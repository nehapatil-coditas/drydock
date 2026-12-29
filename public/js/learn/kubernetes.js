// Lessons about writing Kubernetes files. files is what already lies in the folder when the lesson starts.
import { t } from './foundations.js';
const quiz = (q, a, right, why) => ({ q, a, right, why });

const M = '/home/dev/manifests';
const files = (o) => Object.fromEntries(Object.entries(o).map(([a, b]) => [`${M}/${a}`, b]));
const GO = 'cd ~/manifests';
const deploy = (name, image, more = '', below = '') => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}
spec:
  replicas: 2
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
${more}${below}`;
const service = (name, target) => `apiVersion: v1\nkind: Service\nmetadata:\n  name: ${name}\nspec:\n  selector:\n    app: ${name}\n  ports:\n    - port: 80\n      targetPort: ${target}\n`;
const POD = 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: tea\n  labels:\n    app: tea\nspec:\n  containers:\n    - name: page\n      image: nginx:1.27\n      ports:\n        - containerPort: 80\n';
const PROBES = '          readinessProbe:\n            httpGet:\n              path: /healthz\n              port: 8080\n          resources:\n            requests:\n              cpu: 100m\n              memory: 64Mi\n            limits:\n              memory: 128Mi\n';
const INGRESS = 'apiVersion: networking.k8s.io/v1\nkind: Ingress\nmetadata:\n  name: town\nspec:\n  rules:\n    - host: town.test\n      http:\n        paths:\n          - path: /\n            pathType: Prefix\n            backend:\n              service:\n                name: tea\n                port:\n                  number: 80\n';
const JOB = 'apiVersion: batch/v1\nkind: Job\nmetadata:\n  name: clean\nspec:\n  backoffLimit: 3\n  template:\n    spec:\n      restartPolicy: Never\n      containers:\n        - name: clean\n          image: busybox:1.36\n          command: ["echo", "removed 12 old files"]\n';
const CLAIM = 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata:\n  name: diary\nspec:\n  accessModes:\n    - ReadWriteOnce\n  resources:\n    requests:\n      storage: 2Gi\n';
const DIARY = deploy('diary', 'busybox:1.36', '          command: ["sleep", "infinity"]\n          volumeMounts:\n            - name: paper\n              mountPath: /pages\n', '      volumes:\n        - name: paper\n          persistentVolumeClaim:\n            claimName: diary\n').replace('replicas: 2', 'replicas: 1');

export const manifests = [
  {
    id: 'k8s-yaml', title: 'How to write a Kubernetes file', minutes: 9, view: 'kubernetes', before: [GO], files: files({ 'tea.yaml': POD }),
    goal: 'Read and write YAML, and know the four parts that every file has.',
    parts: [
      { h: 'YAML in five minutes', p: ['YAML is a way to write down data so that people can read it. A line is a **name**, a colon, a **space** and a value. What belongs to something stands below it, two spaces deeper. There are no brackets and no semicolons. The spaces do that job, so they matter.'], table: [['name: tea', 'a name and its value'], ['metadata:\n  name: tea', '`name` belongs to `metadata`'], ['- name: page', 'a dash starts an item of a list'], ['"8080"', 'quotes make a text out of a number'], ['# a comment', 'for people, Kubernetes skips it']] },
      { h: 'Four parts, always', p: ['It does not matter whether you write a Pod, a Service or a CronJob. The top level is always the same.'], tries: [t('cat tea.yaml', 'Find the four words that have no space in front of them.', /^spec:/m)], table: [['apiVersion', 'the group and version the kind belongs to'], ['kind', 'what it is, with a capital letter'], ['metadata', 'its name and its labels'], ['spec', 'what you want. This part is different for each kind']] },
      { h: 'Check, send, look', p: ['You do not have to be brave. `--dry-run=client` reads the file and changes nothing.'], tries: [t('kubectl apply --dry-run=client -f tea.yaml', 'The file can be read, and it would be created.', /created \(dry run\)/), t('kubectl apply -f tea.yaml', 'Now for real.', /pod\/tea created/), t('kubectl apply -f tea.yaml', 'Send it once more: nothing to do.', /unchanged/), t('kubectl get pods -l app=tea', '`-l` finds things by their label.', /tea\s+1\/1\s+Running/)] },
      { h: 'Where do I find the fields?', p: ['Nobody knows them by heart. Ask the cluster with `kubectl explain`, and write the path with dots. Or open **kubernetes.io/docs**, search for the kind, and copy the first example.'], tries: [t('kubectl explain pod.spec.containers', 'Everything that you can write for a container. `-required-` means that you must.', /image\t<string>/), t('kubectl api-resources', 'All kinds, with the right `apiVersion` and the short names.', /deployments\s+deploy\s+apps\/v1/)] },
      { h: 'What the brackets mean', p: ['`kubectl explain` shows a type behind each field. It tells you what to write.'], table: [['<string>', 'a text'], ['<integer>', 'a whole number'], ['<boolean>', '`true` or `false`'], ['<Object> or a name', 'more fields, two spaces deeper'], ['<[]Container>', 'a list: each item starts with a dash'], ['<map[string]string>', 'your own names and values']] },
      { h: 'Clean up with the same file', p: ['The file that creates something can also remove it.'], tries: [t('kubectl delete -f tea.yaml', 'It reads the kind and the name from the file.', /pod "tea" deleted/)] },
    ],
    slip: 'Using the Tab key. YAML only accepts spaces. The editor on this site and most others turn a Tab into spaces for you.',
    quiz: [quiz('What does a dash at the start of a line mean?', ['A minus sign', 'An item of a list', 'A comment'], 1, 'A Pod can have several containers, so `containers` is a list.'), quiz('You forgot what a field is called. What is the fastest way to find out?', ['kubectl explain', 'kubectl logs', 'Try names until one works'], 0, 'For example `kubectl explain pod.spec`.')],
  },
  {
    id: 'k8s-write', title: 'From a command to a file', minutes: 9, view: 'kubernetes', before: [GO], files: files({ 'tea.yaml': `${deploy('tea', 'nginx:1.26')}---\n${service('tea', 80)}` }),
    goal: 'Write a Deployment with its Service, and change it safely.',
    parts: [
      { h: 'Let kubectl write the first version', p: ['Each `kubectl create` command can print the file instead of doing the work. You need two options: `--dry-run=client` creates nothing, and `-o yaml` prints it. With `> FILE` you keep it.'], tries: [t('kubectl create deployment cake --image=nginx:1.27 --dry-run=client -o yaml', 'A complete Deployment. You can delete the lines with `{}`, they are empty.', /kind: Deployment/), t('kubectl create service clusterip cake --tcp=80:8080 --dry-run=client -o yaml', 'The same for a Service. 80 is the port, 8080 is the targetPort.', /targetPort: 8080/), t('kubectl get deployments', 'Nothing was created.', /No resources found/)] },
      { h: 'A box in a box', p: ['A Deployment contains a **template**: the description of one Pod. That is why `spec` appears twice. The outer one belongs to the Deployment, the inner one to the Pod.'], table: [['spec.replicas', 'how many Pods'], ['spec.selector', 'which Pods are mine? The ones with this label'], ['spec.template.metadata.labels', 'the label each new Pod gets. It must be the same!'], ['spec.template.spec.containers', 'what runs in each Pod']] },
      { h: 'Several objects in one file', p: ['Three dashes on a line of their own separate two objects. An app and its Service often live in one file.'], tries: [t('cat tea.yaml', 'Look for `---` in the middle.', /^---$/m), t('kubectl apply -f tea.yaml', 'One file, two objects.', /deployment\.apps\/tea created\s+service\/tea created/)] },
      { h: 'The label is the glue', p: ['The Deployment, its Pods and the Service never mention each other by name. They all use the same label. Write it wrong in one place, and that connection is missing.'], flow: [['Deployment', 'selector: app=tea'], ['Pods', 'labels: app=tea'], ['Service', 'selector: app=tea']], tries: [t('kubectl get endpoints tea', 'Two addresses: the Service has found the Pods.', /tea\s+10\.\S+:80,10\./)] },
      { h: 'Look before you apply', p: ['`kubectl diff` compares your file with the cluster. Lines with `-` go away, lines with `+` are new. When it finds a difference it ends with the code 1, so this is not an error.'], tries: [t('sed -i "s/nginx:1.26/nginx:1.27/" tea.yaml', 'A new version in the file.', null), t('kubectl diff -f tea.yaml', 'Exactly one line changes.', /\+\s+- image: nginx:1\.27/, true), t('kubectl apply -f tea.yaml', 'The Deployment is `configured`, the Service `unchanged`.', /tea configured[\s\S]*unchanged/)] },
    ],
    slip: 'Changing something with a command and forgetting the file. The next `apply` puts the old value back.',
    quiz: [quiz('What does `--dry-run=client -o yaml` do?', ['Creates the object slowly', 'Prints the file and creates nothing', 'Tests the app'], 1, 'With `> FILE` you save it and continue from there.'), quiz('`selector` says `app: tea`. What must the Pod template say?', ['name: tea', 'app: tea under labels', 'Nothing'], 1, 'Otherwise the Deployment is refused.')],
  },
  {
    id: 'k8s-fix', title: 'How to read a Kubernetes error', minutes: 8, view: 'kubernetes', before: [GO], files: files({ 'tea.yaml': deploy('tea', 'nginx:1.27') }),
    goal: 'Know from the message which kind of mistake you are looking for.',
    parts: [
      { h: 'Four gates', p: ['Your file goes through four gates, one after the other. Each has its own typical message. So the first question is always: which gate am I at?'], flow: [['1. Readable?', 'is it YAML'], ['2. Known words?', 'kind and fields'], ['3. Does it fit?', 'values and labels'], ['4. Does it run?', 'image and app']] },
      { h: 'Gate 1: the text', p: ['A missing space or colon, a wrong depth, a Tab. The message begins with `error parsing`, and gives a line. The real mistake is there **or one line above**.'], tries: [t('sed -i "s/kind: Deployment/kind Deployment/" tea.yaml', 'Removes a colon.', null), t('kubectl apply -f tea.yaml', 'It says line 3, but the mistake is in line 2.', /error converting YAML to JSON/, true), t('sed -i "s/kind Deployment/kind: Deployment/" tea.yaml', 'Puts it back.', null)] },
      { h: 'Gate 2: the words', p: ['`no matches for kind` means: wrong `kind` or `apiVersion`. `unknown field` means: a wrong name, or the right name at the wrong depth. The path in the message tells you where Kubernetes has seen it.'], tries: [t('sed -i "s/image:/imgae:/" tea.yaml', 'A typing mistake.', null), t('kubectl apply -f tea.yaml', 'Read the path in quotes. `[0]` is the first item of the list.', /unknown field "spec\.template\.spec\.containers\[0\]\.imgae"/, true), t('sed -i "s/imgae:/image:/" tea.yaml', 'Puts it back.', null)] },
      { h: 'Gate 3: the rules', p: ['The words are right, but the values break a rule. The message ends with the reason: `Required value`, `Invalid value` or `Forbidden`.'], tries: [t('sed -i "s/name: tea/name: Tea_Shop/" tea.yaml', 'Capitals and underscores are not allowed in names.', null), t('kubectl apply -f tea.yaml', 'It even shows an example of a valid name.', /Invalid value: "Tea_Shop"/, true), t('sed -i "s/name: Tea_Shop/name: tea/" tea.yaml', 'Puts it back.', null)] },
      { h: 'Gate 4: it runs, or not', p: ['`created` only means that your wish was accepted. Whether it works, the Pods tell you.'], tries: [t('sed -i "s/nginx:1.27/nginx:1.99/" tea.yaml', 'A version that does not exist.', null), t('kubectl apply -f tea.yaml', 'No complaint at all.', /created/), t('kubectl get pods', 'But here it is.', /ImagePullBackOff/)], table: [['ImagePullBackOff', 'the image does not exist, or you may not read it'], ['CreateContainerConfigError', 'a ConfigMap or Secret is missing'], ['CrashLoopBackOff', 'the app starts and stops. Read `kubectl logs`'], ['Pending', 'no node has room, or a disk is missing'], ['Running, but 0/1', 'the readiness check fails']] },
    ],
    slip: 'Reading only the first words of a long message. The useful part is usually at the end.',
    quiz: [quiz('`unknown field "spec.containers"` in a Deployment. What is wrong?', ['Containers do not exist', 'It is at the wrong depth: it belongs under template.spec', 'The image is missing'], 1, 'The path in the message shows where it was found.'), quiz('`kubectl apply` said `created`. Is your app running?', ['Yes', 'Not certain. Look at the Pods', 'Only after a day'], 1, 'The order was accepted. The work comes after it.')],
  },
  {
    id: 'k8s-health', title: 'Health checks and limits', minutes: 9, view: 'kubernetes', before: [GO], files: files({ 'shop.yaml': deploy('shop', 'shop/web:1.0', PROBES) }),
    goal: 'Tell Kubernetes how to see that an app is well, and how much it may use.',
    parts: [
      { h: 'Running is not the same as working', p: ['Kubernetes sees that a program is running. It cannot see that it hangs, or that it is still loading. So you give it a question to ask, every few seconds: usually a small page like `/healthz` that answers "I am fine".'], table: [['readinessProbe', 'Can you take visitors? If not: send none'], ['livenessProbe', 'Are you still alive? If not: restart'], ['startupProbe', 'Have you started? Until then the other two wait']] },
      { h: 'In the file', p: ['A check belongs to a container, so it stands at the same depth as `image`.'], tries: [t('cat shop.yaml', 'Find `readinessProbe`, and `resources` below it.', /readinessProbe/), t('kubectl apply -f shop.yaml', 'Send it.', /created/), t('kubectl describe pods', 'The line `Readiness` shows the address, how often it asks (`period`) and how many failures it accepts (`failureThreshold`).', /Readiness: +http-get http:\/\/:8080\/healthz/)] },
      { h: 'If the check fails', p: ['A wrong path or port in the check looks like a sick app. The Pod is `Running`, but not ready, and a new release does not get finished.'], tries: [t('sed -i "s/healthz/health/" shop.yaml', 'An address that the app does not have.', null), t('kubectl apply -f shop.yaml', 'Release it.', /configured/), t('kubectl get pods', 'The new Pod stays at `0/1`. The old ones keep working, so no visitor notices.', /0\/1\s+Running/), t('kubectl describe pods', 'The events say why.', /Readiness probe failed: HTTP probe failed with statuscode: 404/)] },
      { h: 'Requests and limits', p: ['A node is shared by many apps. The **request** is a reservation, like a table in a restaurant. Kubernetes only puts a Pod on a node that has that much free. The **limit** is the most it can take.'], table: [['cpu: 500m', 'half a core. `1` is a whole one'], ['memory: 256Mi', '256 mebibytes. Mind the capital M'], ['more CPU than the limit', 'the app gets slower'], ['more memory than the limit', 'the app is killed: `OOMKilled`']], tries: [t('kubectl describe node node-a', 'How much there is, and how much is already reserved.', /Capacity|Allocat/)] },
    ],
    slip: 'Writing `memory: 128m`. A small m means a thousandth, so that is less than one byte. You mean `128Mi`.',
    quiz: [quiz('The app needs 40 seconds to load. Which check keeps visitors away until then?', ['readinessProbe', 'livenessProbe', 'None, that is not possible'], 0, 'A Pod that is not ready gets no requests.'), quiz('A container uses more memory than its limit. What happens?', ['It gets more', 'It is stopped and started again', 'It becomes slower'], 1, 'The reason is `OOMKilled`. For CPU it would only become slower.')],
  },
  {
    id: 'k8s-ingress', title: 'The front door: Ingress', minutes: 8, view: 'kubernetes', before: [GO, 'kubectl create deployment tea --image=nginx:1.27 --replicas=2', 'kubectl expose deployment tea --port=80'], files: files({ 'ingress.yaml': INGRESS }),
    goal: 'Understand how a request from the internet finds the right app.',
    parts: [
      { h: 'Three ways in', p: ['A Service of the usual type `ClusterIP` can only be reached from inside. There are three ways to open it.'], table: [['type: NodePort', 'the same high port on each machine. For trying things out'], ['type: LoadBalancer', 'the cloud gives each Service its own load balancer. Each one costs money'], ['Ingress', 'one door for many Services, with names, paths and https']] },
      { h: 'A receptionist', p: ['An Ingress is like the reception of an office building. Visitors say who they want to see, and are sent to the right floor. The rules are the Ingress. The person who reads them is a program, the **ingress controller**. Without one, the rules do nothing. Many clusters do not have one when they are new.'], flow: [['Browser', 'town.test/'], ['Ingress', 'which rule fits?'], ['Service', 'tea, port 80'], ['Pod', 'answers']] },
      { h: 'Read a rule', p: ['Host, path, Service, port. It looks long because each of them has its own depth.'], tries: [t('cat ingress.yaml', 'Read it from top to bottom like a sentence.', /host: town\.test/), t('kubectl apply -f ingress.yaml', 'Create it.', /created/), t('kubectl describe ingress town', 'The rules as a table, with the Pods they lead to.', /town\.test/), t('curl http://town.test/', 'From outside, through the front door.', /Welcome to nginx/)] },
      { h: 'Several apps, one address', p: ['Each path can lead to another Service. `Prefix` matches the path and everything below it, `Exact` only the path itself. If several fit, the longest one wins.'], code: 'paths:\n  - path: /            # everything else\n    pathType: Prefix\n    backend:\n      service:\n        name: web\n        port:\n          number: 80\n  - path: /pay         # wins for /pay and /pay/card\n    pathType: Prefix\n    backend:\n      service:\n        name: payments\n        port:\n          number: 8000' },
      { h: 'What the numbers tell you', p: ['The error page of the Ingress already says where to look.'], tries: [t('kubectl scale deploy/tea --replicas=0', 'Nobody is there any more.', /scaled/), t('curl http://town.test/', '503: the rule is right, but no Pod is ready.', /503/)], table: [['404', 'no rule fits this host and path'], ['503', 'the Service has no Pod that is ready'], ['502', 'the Pod is there, but refuses the connection. Often a wrong port'], ['504', 'the Pod takes too long']] },
    ],
    slip: 'Creating the Ingress in another namespace than the Service. It only sees Services next to it.',
    quiz: [quiz('Ten small apps need an address on the internet. What is the usual solution?', ['Ten load balancers', 'One Ingress with ten rules', 'Ten clusters'], 1, 'One door, and rules that send each visitor to the right app.'), quiz('The Ingress answers `503`. What do you check first?', ['The DNS', 'Whether Pods are ready behind the Service', 'The browser'], 1, '`kubectl get endpoints` shows it.')],
  },
  {
    id: 'k8s-jobs', title: 'Jobs and CronJobs', minutes: 8, view: 'kubernetes', before: [GO], files: files({ 'clean.yaml': JOB }),
    goal: 'Run work that has an end, once or at fixed times.',
    parts: [
      { h: 'A shop and a delivery', p: ['A web server is like a shop: it should be open all the time. A backup is like a delivery: it is done once, and then it is finished. If you ran a backup as a Deployment, Kubernetes would start it again each time it ends.'], table: [['Deployment', 'must always run'], ['Job', 'must end successfully once'], ['CronJob', 'creates a Job at fixed times']] },
      { h: 'A Job', p: ['A Job contains a Pod template, just like a Deployment. Two fields are special: `restartPolicy`, which you must write, and `backoffLimit`, how often it is tried again.'], tries: [t('cat clean.yaml', 'The `command` is a list: the program first, then what it gets.', /restartPolicy: Never/), t('kubectl apply -f clean.yaml', 'It starts at once.', /created/), t('kubectl wait --for=condition=complete job/clean', 'Waits for the end. Good in scripts.', /condition met/), t('kubectl logs job/clean', 'What it printed.', /removed 12 old files/), t('kubectl get pods', '`Completed`. That is a success, even though it says `0/1`.', /Completed/)] },
      { h: 'Without a file', p: ['For a quick one, a command is enough. Everything after `--` runs in the container.'], tries: [t('kubectl create job hello --image=busybox:1.36 -- echo hello', 'One line, one Job.', /created/), t('kubectl get jobs', 'Both are finished: `1/1`.', /hello\s+Complete\s+1\/1/)] },
      { h: 'The five fields of a schedule', p: ['The way to write times is much older than Kubernetes. It comes from the program **cron** on Linux. A star means "every".'], table: [['* * * * *', 'minute, hour, day of the month, month, day of the week'], ['0 3 * * *', 'every night at 3:00'], ['*/15 * * * *', 'every 15 minutes'], ['30 8 * * 1', 'Mondays at 8:30'], ['0 0 1 * *', 'on the first of each month']] },
      { h: 'A CronJob', p: ['A CronJob wraps a Job, which wraps a Pod. Write the schedule in quotes, because a star has a meaning in YAML.'], tries: [t('kubectl create cronjob tidy --image=busybox:1.36 --schedule="*/5 * * * *" -- echo tidy', 'Every five minutes.', /created/), t('sleep 300', 'Lets five minutes pass. On this site you do not have to wait for it.', null), t('kubectl get jobs', 'It has made a Job by itself. The number at the end is the time.', /tidy-\d+/), t('kubectl create job try --from=cronjob/tidy', 'Do not wait for the clock: this starts one now.', /created/)] },
    ],
    slip: 'Forgetting the time zone. The schedule normally follows UTC, unless you set `timeZone`.',
    quiz: [quiz('What does `0 3 * * *` mean?', ['Every 3 minutes', 'Every night at 3', 'Three times a day'], 1, 'Minute 0, hour 3, every day.'), quiz('A Pod of a Job shows `0/1` and `Completed`. What do you do?', ['Nothing, it was successful', 'Restart it', 'Delete the cluster'], 0, 'It has finished its work, so nothing is running any more.')],
  },
  {
    id: 'k8s-storage', title: 'Disks for Pods', minutes: 8, view: 'kubernetes', before: [GO], files: files({ 'claim.yaml': CLAIM, 'diary.yaml': DIARY }),
    goal: 'Keep data when a Pod is replaced.',
    parts: [
      { h: 'A hotel room', p: ['A container is like a hotel room. You can put things in it, but when you leave, it is cleaned and the next guest finds it empty. If you want to keep something, you need a locker that is not in the room.'], table: [['the container itself', 'gone when the container is replaced'], ['emptyDir', 'gone when the Pod is replaced'], ['PersistentVolumeClaim', 'stays until you delete the claim']] },
      { h: 'Ask for a disk', p: ['You do not create the disk. You write a **claim**: I need 2 GiB. The cluster finds or creates a disk, the **PersistentVolume**, and ties the two together. In a cloud this is a real disk, and it costs money.'], tries: [t('cat claim.yaml', 'A name, a size, and who may use it at once.', /storage: 2Gi/), t('kubectl apply -f claim.yaml', 'Ask.', /created/), t('kubectl get pvc', '`Bound`: you have it. `Pending` would mean that nobody gives you one.', /diary\s+Bound/), t('kubectl get pv', 'The disk that was created for you.', /default\/diary/)] },
      { h: 'Connect it in two places', p: ['First the Pod gets the disk: `volumes`. Then a container opens it at a folder: `volumeMounts`. The name connects both, and you choose it.'], code: 'spec:\n  containers:\n    - name: diary\n      image: busybox:1.36\n      volumeMounts:\n        - name: paper          # the same name ...\n          mountPath: /pages    # the folder the app sees\n  volumes:\n    - name: paper              # ... as here\n      persistentVolumeClaim:\n        claimName: diary       # your claim', tries: [t('kubectl apply -f diary.yaml', 'An app with a disk.', /created/), t('kubectl exec deploy/diary -- sh -c "echo monday > /pages/week.txt"', 'Writes a file inside the Pod.', null)] },
      { h: 'The test', p: ['Only believe it after you have seen it.'], tries: [t('kubectl delete pod -l app=diary', 'The Pod goes, and the Deployment makes a new one.', /deleted/), t('kubectl exec deploy/diary -- cat /pages/week.txt', 'The new Pod can read what the old one wrote.', /monday/)] },
      { h: 'What to keep in mind', p: ['`ReadWriteOnce` means that only **one node** can use the disk at a time. So an app with such a disk usually has one replica. And if you delete the claim, the disk is normally deleted with it. A disk is not a backup.'], table: [['ReadWriteOnce', 'one node reads and writes. The usual one'], ['ReadOnlyMany', 'many nodes, read only'], ['ReadWriteMany', 'many nodes. Needs a network file system']] },
    ],
    slip: 'Running a database in a Pod without a volume. It works very well, until the first restart.',
    quiz: [quiz('Which part says in which folder the app finds the disk?', ['volumes', 'volumeMounts', 'the claim'], 1, '`mountPath` is the folder.'), quiz('A claim is `Pending` for a long time. What does that mean?', ['The disk is full', 'No disk has been given to it yet', 'The Pod is slow'], 1, '`kubectl describe pvc` tells you why.')],
  },
  {
    id: 'k8s-app', title: 'How the pieces form an app', minutes: 9, view: 'kubernetes', before: [GO], files: files({ '10-base.yaml': 'apiVersion: v1\nkind: Namespace\nmetadata:\n  name: cafe\n---\napiVersion: v1\nkind: ConfigMap\nmetadata:\n  name: settings\n  namespace: cafe\ndata:\n  CITY: Oslo\n', '20-menu.yaml': `${deploy('menu', 'nginx:1.27', '          envFrom:\n            - configMapRef:\n                name: settings\n').replace('  name: menu\nspec', '  name: menu\n  namespace: cafe\nspec')}---\n${service('menu', 80).replace('  name: menu\n', '  name: menu\n  namespace: cafe\n')}` }),
    goal: 'See the whole picture: which object does what, and in which order you write them.',
    parts: [
      { h: 'The way of a request', p: ['Follow a visitor from left to right. Every object that you have learned has its place.'], flow: [['Ingress', 'which app?'], ['Service', 'which Pod?'], ['Pod', 'does the work'], ['ConfigMap, Secret', 'tell it how']] },
      { h: 'Which object for what?', p: ['Before you write anything, ask what each part of your app needs.'], table: [['It runs all the time', 'Deployment'], ['Others must reach it', 'Service'], ['People on the internet must reach it', 'Ingress'], ['It needs settings', 'ConfigMap'], ['It needs a password', 'Secret'], ['It stores files', 'PersistentVolumeClaim'], ['It does something every night', 'CronJob']] },
      { h: 'A room of its own', p: ['A **namespace** is a room in the cluster. Names only have to be unique inside a room, and you can delete the whole room at once. Give each command `-n ROOM`, or it looks into the room `default`.'], tries: [t('kubectl apply -f 10-base.yaml', 'First the room and the settings.', /namespace\/cafe created/), t('kubectl apply -f 20-menu.yaml', 'Then an app that uses them.', /created/), t('kubectl get pods', 'Nothing? You are looking into `default`.', /No resources found/), t('kubectl get all -n cafe', 'Here they are.', /pod\/menu-/)] },
      { h: 'A whole folder', p: ['`-f` also accepts a folder. The files are sent in alphabetical order. That is why many teams put a number in front of the names.'], tries: [t('ls', 'The number sets the order.', /10-base\.yaml/), t('kubectl apply -f .', 'A dot is the folder you are in. All of it is already there.', /unchanged/)] },
      { h: 'Look for a mistake from the front to the back', p: ['When a page does not come up, walk the same way as the request and check each station.'], table: [['kubectl describe ingress', 'is there a rule for this address?'], ['kubectl get endpoints', 'does the Service have Pods?'], ['kubectl get pods', 'are they ready?'], ['kubectl logs', 'what does the app say?']], tries: [t('kubectl get endpoints -n cafe', 'Two Pods behind the Service.', /menu\s+10\./), t('kubectl exec -n cafe deploy/menu -- env', 'Has the setting arrived in the Pod?', /CITY=Oslo/)] },
      { h: 'What comes later', p: ['With many apps the files begin to look alike. Then teams use **Helm** or **Kustomize**, which fill in templates, and **Argo CD** or **Flux**, which apply everything from Git by themselves. They all produce the same YAML that you can now read.'] },
    ],
    slip: 'Writing everything at once and applying it at the end. Write one object, apply it, check it, and go on.',
    quiz: [quiz('`kubectl get pods` shows nothing, but you have just created some. What is likely?', ['They are in another namespace', 'The cluster is broken', 'Pods are invisible'], 0, 'Add `-n NAME`, or `-A` for all namespaces.'), quiz('Your app needs a database password. Where does it belong?', ['In the image', 'In a Secret', 'In the ConfigMap'], 1, 'And not in Git as readable text.')],
  },
];
// The lessons that were there before, with the new ones in the same places as their labs.
export const withManifests = (old) => {
  const all = [...old, ...manifests];
  return ['k8s-deploy', 'k8s-yaml', 'k8s-service', 'k8s-write', 'k8s-fix', 'k8s-config', 'k8s-health', 'k8s-rollout', 'k8s-ingress', 'k8s-jobs', 'k8s-storage', 'k8s-netpol', 'k8s-app'].map((id) => all.find((l) => l.id === id));
};
