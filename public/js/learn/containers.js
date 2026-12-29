import { t } from './foundations.js';
const quiz = (q, a, right, why) => ({ q, a, right, why });

export const docker = [
  {
    id: 'docker-run', title: 'Images and containers', minutes: 8, view: 'docker', before: ['cd ~'],
    goal: 'Know the difference between an image and a container, and run one.',
    parts: [
      { h: '"It works on my machine"', p: ['A program needs more than its code: a language, libraries, settings. If the server has a different version of any of them, the program breaks there. Docker packs the program **together with** everything it needs, so it runs the same everywhere.'] },
      { h: 'The recipe result and the running copy', p: ['An **image** is the finished package. It never changes. A **container** is a running copy of an image. From one image you can start many containers, and throw them away without losing the image.', 'An image has a name and a **tag**, such as `nginx:1.27-alpine`: the program, and which version of it.'], tries: [t('docker run -d --name hello nginx:1.27-alpine', 'Docker downloads the image, starts a container and prints its ID. `-d` means detached, in the background. `--name` gives it a name you can use.', /[0-9a-f]{12}/), t('docker ps', 'The containers that run now.', /hello/)] },
      { h: 'Reach it from outside', p: ['A container has its own private network. Its port 80 is not the port 80 of your machine. With `-p 8080:80` you connect them: **your** port first, then the port **inside**.'], flow: [['Browser', 'localhost:8080'], ['Your machine', 'port 8080'], ['Container', 'port 80']], tries: [t('curl localhost:80', 'You reach the web server of the machine itself, not the container.', /Sandbox/), t('docker run -d --name open -p 8080:80 nginx:1.27-alpine', 'A second container from the same image, this time with a published port.', /[0-9a-f]{12}/), t('curl localhost:8080', 'Now the container answers.', /nginx/i)] },
      { h: 'Look inside, and clean up', p: ['`docker exec` runs a command inside a running container. `docker logs` shows what the program printed. A stopped container still exists until you remove it.'], tries: [t('docker exec hello whoami', 'Inside the container you are a different user, on what looks like a different machine.', /root/), t('docker rm -f hello open', '`-f` stops and removes in one go.', /hello/), t('docker ps -a', '`-a` shows stopped ones too. The list is empty. The image is still there for next time.', /CONTAINER ID/)] },
    ],
    slip: 'Swapping the two numbers in `-p`. It is always outside:inside.',
    quiz: [quiz('What is a container?', ['A running copy of an image', 'Another word for an image', 'A kind of server you rent'], 0, 'The image is the package. The container is that package at work.'), quiz('With `-p 9000:80`, which address do you open on your machine?', ['localhost:80', 'localhost:9000', 'localhost:9080'], 1, 'The first number is the port on your machine.')],
  },
  {
    id: 'docker-build', title: 'Building your own image', minutes: 9, view: 'docker', before: ['cd ~/app'],
    goal: 'Read a Dockerfile and understand why the order of its lines matters.',
    parts: [
      { h: 'A Dockerfile is a recipe', p: ['You describe the image in a text file named `Dockerfile`. Docker follows it from top to bottom.'], table: [['FROM node:22-alpine', 'start from an image that already has Node.js'], ['WORKDIR /app', 'work in this directory inside the image'], ['COPY . .', 'copy files from your machine into the image'], ['RUN npm ci', 'run a command while building'], ['CMD ["node", "server.js"]', 'what a container does when it starts']], tries: [t('cat Dockerfile', 'The file for this small app.', /FROM node/), t('docker build -t hello:1 .', '`-t` names the image. The dot at the end means "the files are here". Each step prints a line.', /hello:1|naming/)] },
      { h: 'RUN or CMD?', p: ['This confuses everyone once. `RUN` happens **once, during the build**, and its result is stored in the image: installing libraries, for example. `CMD` happens **each time a container starts**.'], tries: [t('docker run -d --name hi -p 3000:3000 hello:1', 'Starting a container runs the `CMD`.', /[0-9a-f]{12}/), t('curl localhost:3000', 'Your own image answers.', /sandbox/i)] },
      { h: 'Layers and the cache', p: ['Each instruction creates a **layer**. When you build again, Docker reuses a layer if nothing it depends on has changed. After the first layer that did change, everything below is built again.'], tries: [t('docker build -t hello:2 .', 'Nothing changed, so the steps say CACHED and the build is instant.', /CACHED/)], after: ['So put what rarely changes at the top. Installing libraries is slow and depends only on `package.json` and `package-lock.json`. Copy those two first, install, and copy your source code after that. Then a change in your code does not reinstall everything.'] },
    ],
    slip: 'Putting `COPY . .` before the install step. Every small edit then installs all libraries again.',
    quiz: [quiz('Which instruction installs libraries into the image?', ['CMD', 'RUN', 'EXPOSE'], 1, '`RUN` executes during the build and keeps the result.'), quiz('You changed only `server.js`. Which order rebuilds fastest?', ['Copy everything, then install', 'Install, then copy package.json', 'Copy package files, install, then copy the source'], 2, 'The install layer does not depend on `server.js`, so it comes from the cache.')],
  },
  {
    id: 'docker-slim', title: 'Small images are safer images', minutes: 7, view: 'docker', before: ['cd ~/app', 'docker build -t app:big .', 'docker pull nginx:1.27-alpine'],
    goal: 'Find out why an image is big, and use two stages to shrink it.',
    parts: [
      { h: 'Why size matters', p: ['An image is downloaded each time it is deployed to a new machine. A big one makes that slow. And each program inside it is one more thing that can have a security hole. What is not there cannot be attacked.'], tries: [t('docker images', 'Compare the sizes. Images that end in `alpine` are based on a very small Linux.', /SIZE/), t('docker history app:big', 'Which layer adds how much? Read this before you optimize.', /COPY/)] },
      { h: 'Leave things out', p: ['`COPY . .` copies the whole directory, including the Git history and libraries for your own machine. A file named `.dockerignore` lists what to leave out. It works like `.gitignore`.'] },
      { h: 'Build in one image, ship another', p: ['To build a website you need compilers and tools. To serve it you need only the finished files. A **multi-stage build** has two `FROM` lines. The first image does the work. The second takes only the result, and the first is thrown away.'], code: '# Stage 1: the workshop\nFROM node:22-alpine AS build\nWORKDIR /app\nCOPY . .\nRUN npm ci && npm run build\n\n# Stage 2: what you ship\nFROM nginx:1.27-alpine\nCOPY --from=build /app/dist /usr/share/nginx/html', flow: [['Stage 1: build', 'tools, sources, libraries'], ['COPY --from', 'only the finished files'], ['Stage 2: run', 'small and simple']] },
    ],
    slip: 'Deleting files in a later `RUN` to save space. The earlier layer still contains them, so the image does not get smaller.',
    quiz: [quiz('What does `COPY --from=build` do?', ['Copies files from an earlier stage', 'Copies the whole first image', 'Copies from your machine'], 0, 'Only the paths you name come along.'), quiz('What is `.dockerignore` for?', ['Stopping containers', 'Keeping files out of the build', 'Hiding images'], 1, 'Typical entries are `.git` and `node_modules`.')],
  },
  {
    id: 'docker-network', title: 'Networks and volumes', minutes: 8, view: 'docker', before: ['cd ~'],
    goal: 'Let containers find each other, and keep data when they are gone.',
    parts: [
      { h: 'Containers need a shared network', p: ['An app and its database usually run in two containers. To talk, they must be on the same **network**. On a network that you create, Docker also gives them names: a container is reachable by its container name.'], tries: [t('docker network create backyard', 'A new, empty network.', /[0-9a-f]{12}|backyard/), t('docker run -d --name site --network backyard nginx:1.27-alpine', 'A web server on it. Notice that no port is published.', /[0-9a-f]{12}/), t('docker run --rm --network backyard alpine:3.20 wget -qO- http://site', 'A second container finds the first by its name, `site`. `--rm` removes this one as soon as it finishes.', /nginx/i)] },
      { h: 'No published port needed', p: ['`-p` opens a door for the world outside. Containers on the same network do not need it. That is good: a database should not have a door to the outside.'] },
      { h: 'Data disappears with the container', p: ['Files written inside a container belong to that container. Remove it, and they are gone. For data that must stay, attach a **volume**: storage that Docker keeps outside of any container.'], tries: [t('docker run --rm -v diary:/notes alpine:3.20 sh -c "echo day one > /notes/log.txt"', '`-v diary:/notes` attaches the volume `diary` at `/notes`. The container writes a file and is removed.', null), t('docker run --rm -v diary:/notes alpine:3.20 cat /notes/log.txt', 'A completely new container, and the text is still there.', /day one/)] },
    ],
    slip: 'Using `localhost` to reach another container. Inside a container, `localhost` is that container itself. Use the other one’s name.',
    quiz: [quiz('Two containers cannot find each other by name. What is the likely cause?', ['They are not on the same network that you created', 'They need the same image', 'A port is not published'], 0, 'Names work on networks you create, not on the default one.'), quiz('Where should database files live?', ['Inside the container', 'In a volume', 'In the image'], 1, 'Then the container can be replaced without losing data.')],
  },
  {
    id: 'docker-compose', title: 'A whole stack in one file', minutes: 8, view: 'docker', before: ['mkdir ~/blog', 'cd ~/blog', "printf 'services:\\n  web:\\n    image: nginx:1.27-alpine\\n    ports:\\n      - \"8080:80\"\\n  cache:\\n    image: redis:7-alpine\\n' > compose.yaml"],
    goal: 'Read a Compose file, and start, inspect and stop a stack.',
    parts: [
      { h: 'From commands to a description', p: ['Three containers, a network and a volume mean five long commands in the right order. **Compose** replaces them with one file that describes the result. You can review it, commit it to Git, and start everything with one command.'], tries: [t('cat compose.yaml', 'Two **services**, `web` and `cache`. Each becomes a container. The indentation matters: in YAML it says what belongs to what.', /services:/)] },
      { h: 'Up, look, down', p: ['Run these in the directory that contains the file.'], tries: [t('docker compose up -d', 'Creates a network and both containers.', /Started|Created/), t('docker compose ps', 'What is running in this stack?', /web/), t('curl localhost:8080', 'The web server answers.', /nginx/i), t('docker compose logs cache', 'The output of one service. This is where you look when one does not start.', /./), t('docker compose down', 'Stops and removes the containers and the network. Named volumes stay.', /Removed/)] },
      { h: 'How the services talk', p: ['Compose puts them all on one network, and the **service name is the host name**. The web app reaches the database at `db`, not at `localhost`. `depends_on` tells Compose which one to start first.'], code: 'services:\n  api:\n    build: ./api\n    depends_on: [db]\n  db:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_PASSWORD: practice\n    volumes:\n      - data:/var/lib/postgresql/data\nvolumes:\n  data:' },
    ],
    slip: 'Mixing tabs and spaces, or indenting one line differently. YAML then means something else, or nothing at all.',
    quiz: [quiz('The service is called `db`. Which host name does the app use?', ['localhost', 'postgres', 'db'], 2, 'The service name is the host name on the network Compose creates.'), quiz('What happens to a named volume on `docker compose down`?', ['It stays', 'It is deleted', 'It is copied into the image'], 0, 'Only `down -v` removes it.')],
  },
];

const K = ['cd ~', 'kubectl create deployment site --image=nginx:1.27 --replicas=2'];
export const kubernetes = [
  {
    id: 'k8s-deploy', title: 'What Kubernetes does for you', minutes: 9, view: 'kubernetes', before: ['cd ~'],
    goal: 'Understand Pods, Deployments and the idea of a wanted state.',
    parts: [
      { h: 'Who restarts it at 3 a.m.?', p: ['Docker runs containers on one machine. But what if that machine fails, or you need twenty copies, or one of them crashes at night? Kubernetes takes a group of machines, called a **cluster**, and keeps your containers running on them. You tell it **what you want**, and it keeps working until that is true.'], flow: [['You', 'I want 3 copies'], ['Kubernetes', 'compares and acts'], ['Cluster', '3 copies running']] },
      { h: 'Four words', p: ['You need only these to begin.'], table: [['Node', 'one machine in the cluster'], ['Pod', 'one running copy of your app, usually one container'], ['Deployment', 'says which app and how many Pods, and replaces lost ones'], ['kubectl', 'the command you talk to the cluster with']], tries: [t('kubectl get nodes', 'This cluster has two machines.', /node-a[\s\S]*node-b/)] },
      { h: 'Create a Deployment', p: ['You do not create Pods yourself. You create a Deployment, and it creates them.'], tries: [t('kubectl create deployment site --image=nginx:1.27 --replicas=2', 'Look at the diagram: two Pods appear on the nodes.', /created/), t('kubectl get pods', 'Pod names are generated: the Deployment, and a random ending. `1/1` under READY means its one container is ready.', /1\/1/)] },
      { h: 'Change the wish', p: ['To get more copies, change the number. Kubernetes works out what is missing.'], tries: [t('kubectl scale deployment site --replicas=4', 'Two more appear.', /scaled/), t('kubectl get deployment site', '`4/4`: four wanted, four ready.', /4\/4/)], after: ['In the lab you will delete a Pod and watch the Deployment replace it. That is the same mechanism: the wish says four, there are three, so it makes one.'] },
    ],
    slip: 'Trying to repair one Pod by hand. Pods are replaceable. Change the Deployment, and it makes new ones.',
    quiz: [quiz('What replaces a Pod that has disappeared?', ['You do, with docker run', 'The Deployment', 'Nothing'], 1, 'It notices that fewer Pods exist than wanted.'), quiz('What is a node?', ['A running copy of the app', 'A configuration file', 'A machine in the cluster'], 2, 'Pods run on nodes.')],
  },
  {
    id: 'k8s-service', title: 'Services and labels', minutes: 9, view: 'kubernetes', before: K,
    goal: 'Understand how requests find the right Pods.',
    parts: [
      { h: 'A moving target', p: ['Each Pod has its own address, and a replacement gets a new one. So nobody should remember a Pod’s address. A **Service** is a fixed name that forwards to whichever Pods are there now, like the main number of a company.'], tries: [t('kubectl get pods -o wide', 'The IP column shows the address of each Pod. They change with every replacement.', /10\./)] },
      { h: 'Labels connect them', p: ['How does a Service know its Pods? By **labels**, small notes attached to them. A Service has a **selector**, for example `app=site`, and takes every ready Pod that carries it. There is no list to maintain. But if the texts differ by one letter, it finds nothing.'], tries: [t('kubectl get pods --show-labels', 'Each Pod carries `app=site`.', /app=site/), t('kubectl expose deployment site --port=80', 'Creates a Service with the right selector. It appears below the nodes. Try its **Send 8 requests** button.', /exposed|created/), t('kubectl get endpoints site', 'The **endpoints** are the Pods it found. If this is empty, the selector is wrong or no Pod is ready.', /10\./)] },
      { h: 'Two ports', p: ['A Service has a door of its own and passes the request on to a door of the Pod.'], flow: [['Client', 'http://site'], ['Service: port', '80'], ['Pod: targetPort', 'where the app listens']], tries: [t('kubectl describe svc site', 'Find Port, TargetPort and Endpoints. These lines solve most Service problems.', /TargetPort/)] },
      { h: 'Files instead of commands', p: ['In real work you describe objects in YAML files and send them with `kubectl apply -f FILE`. The file goes into Git, so everyone can see what should exist.'], code: 'apiVersion: v1\nkind: Service\nmetadata:\n  name: site\nspec:\n  selector:\n    app: site          # must match the Pod labels\n  ports:\n    - port: 80         # the door of the Service\n      targetPort: 80   # the door of the app' },
    ],
    slip: 'Searching for a network problem when the endpoints are empty. Compare the selector with the labels first.',
    quiz: [quiz('A Service has no endpoints. What do you check first?', ['The labels and the selector', 'The size of the image', 'The number of nodes'], 0, 'If they do not match, the Service finds no Pods.'), quiz('The app listens on 8080 and clients use port 80. What is right?', ['port: 8080, targetPort: 80', 'port: 80, targetPort: 8080', 'port: 80, targetPort: 80'], 1, '`port` is for the clients. `targetPort` is where the app listens.')],
  },
  {
    id: 'k8s-config', title: 'Settings and secrets', minutes: 8, view: 'kubernetes', before: ['cd ~'],
    goal: 'Keep settings outside of the image, and know what a Secret does not protect.',
    parts: [
      { h: 'One image, many places', p: ['The test system and the live system use different databases. You do not want to build an image for each. So the image stays the same, and the settings come from outside, as **environment variables**: named values that a program reads when it starts.'], flow: [['ConfigMap', 'ordinary settings'], ['Environment', 'DB_HOST=...'], ['Your app', 'reads it at start']] },
      { h: 'ConfigMap', p: ['A ConfigMap is a small table of names and values in the cluster.'], tries: [t('kubectl create configmap shop-settings --from-literal=COLOR=green', 'Stores one setting.', /created/), t('kubectl get configmap shop-settings -o yaml', 'You find it under `data`.', /COLOR: green/)] },
      { h: 'Secret', p: ['A Secret looks almost the same and is meant for passwords. Its values are written in **base64**. That is an encoding, not a lock: anyone can turn it back.'], tries: [t('kubectl create secret generic shop-secret --from-literal=PIN=1234', 'Stores a password for practice.', /created/), t('kubectl get secret shop-secret -o jsonpath={.data.PIN}', 'Unreadable at first sight.', /MTIzNA==/), t('echo MTIzNA== | base64 -d', 'And readable again, without any key. So limit who may read Secrets.', /1234/)] },
      { h: 'Give them to a Pod', p: ['In the Deployment, `envFrom` loads all values as environment variables. If the ConfigMap or Secret does not exist, the Pod cannot start. `kubectl describe pod` tells you which one is missing, at the bottom, under **Events**.'], code: 'containers:\n  - name: api\n    image: shop/api:1.0\n    envFrom:\n      - configMapRef:\n          name: shop-settings\n      - secretRef:\n          name: shop-secret' },
    ],
    slip: 'Committing a Secret file to Git because it "is encoded". It is as readable as plain text.',
    quiz: [quiz('Is base64 encryption?', ['Yes', 'No, anyone can decode it', 'Only in Kubernetes'], 1, 'There is no key. It only makes any data safe to write as text.'), quiz('A Pod does not start. Where do you read why?', ['kubectl describe pod, under Events', 'In the Dockerfile', 'kubectl get nodes'], 0, 'Events tell you what the cluster tried and what failed.')],
  },
  {
    id: 'k8s-rollout', title: 'Releasing without downtime', minutes: 8, view: 'kubernetes', before: ['cd ~', 'kubectl create deployment site --image=nginx:1.26 --replicas=3'],
    goal: 'Understand rolling updates, readiness and rollback.',
    parts: [
      { h: 'A few at a time', p: ['To release a new version, you change the image in the Deployment. Kubernetes does not stop everything. It starts a new Pod, waits until it is ready, removes an old one, and repeats. Users notice nothing.'], flow: [['3 old', ''], ['2 old, 1 new', 'wait until ready'], ['1 old, 2 new', 'wait until ready'], ['3 new', 'done']], tries: [t('kubectl set image deploy/site nginx=nginx:1.27', '`nginx=` is the name of the container, and the rest is the new image.', /updated/), t('kubectl rollout status deploy/site', 'Waits for the result. In a script, it fails if the release fails.', /successfully rolled out/)] },
      { h: 'Ready is more than running', p: ['A program can run and still not be able to answer, because it is loading data, for example. A **readiness probe** is a question that Kubernetes asks each Pod: "can you serve?" Only Pods that say yes receive requests, and only then does the update continue.', 'Without a probe, a Pod counts as ready the moment its process starts. Then a broken version can replace a good one.'], code: 'readinessProbe:\n  httpGet:\n    path: /healthz\n    port: 8080' },
      { h: 'The way back', p: ['Kubernetes keeps earlier versions of the Deployment. Going back is one command, and you should not hesitate to use it. Find the cause afterwards.'], tries: [t('kubectl set image deploy/site nginx=nginx:9.99', 'A version that does not exist.', /updated/), t('kubectl get pods', 'The new Pod cannot fetch its image. The old ones still run, so users are fine.', /ImagePull|ErrImage/), t('kubectl rollout undo deploy/site', 'Back to the last good version.', /rolled back/), t('kubectl rollout status deploy/site', 'All is well.', /successfully rolled out/)] },
    ],
    slip: 'Repairing a bad release while users wait. Roll back first, then look for the cause in peace.',
    quiz: [quiz('What does a readiness probe decide?', ['Whether a Pod receives requests', 'How many nodes there are', 'Which image is used'], 0, 'It also decides whether an update may continue.'), quiz('A release is broken. What comes first?', ['Read all logs', 'Delete the cluster', 'kubectl rollout undo'], 2, 'Help the users first. The evidence is still there afterwards.')],
  },
  {
    id: 'k8s-netpol', title: 'Who may talk to whom', minutes: 7, view: 'kubernetes', before: ['cd ~', 'kubectl create deployment bank --image=nginx:1.27', 'kubectl expose deployment bank --port=80', 'kubectl create deployment shop --image=nginx:1.27'],
    goal: 'Read a NetworkPolicy and understand "deny first".',
    parts: [
      { h: 'Open by default', p: ['In a new cluster, each Pod can reach every other Pod. That is convenient, and it means one broken-into app can knock at every door, including the one of the payment system.'], tries: [t('kubectl run visitor --rm -it --image=busybox:1.36 -- wget -qO- http://bank', 'A Pod that has nothing to do with the bank gets an answer.', /nginx/i)] },
      { h: 'A guest list', p: ['A **NetworkPolicy** selects Pods and lists who may connect to them. The rule to remember: as soon as **one** policy selects a Pod, everything that is not listed is refused. An empty list means nobody.', '`ingress` means traffic coming in, `egress` traffic going out.'], code: 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: bank\nspec:\n  podSelector:\n    matchLabels:\n      app: bank          # who is protected\n  policyTypes: [Ingress]\n  ingress:\n    - from:\n        - podSelector:\n            matchLabels:\n              app: shop  # who may come in' },
      { h: 'How a refusal looks', p: ['A blocked connection does not say "forbidden". It simply gets no answer, until the program gives up: a **timeout**. "Connection refused" is different: there, the machine answered that nobody is listening.'], table: [['timed out', 'something drops the traffic: a policy or a firewall'], ['refused', 'reached, but nothing listens on that port'], ['could not resolve host', 'the name is wrong or does not exist']] },
    ],
    slip: 'Blocking everything and testing only that the attacker is out. Test that the allowed app still gets in.',
    quiz: [quiz('A policy selects a Pod and has no ingress rules. Who can connect?', ['Everyone', 'Nobody', 'Only Pods on the same node'], 1, 'Once selected, only what is listed may come in.'), quiz('A request times out. What is more likely?', ['Traffic is being dropped', 'The app is not listening on the port'], 0, 'If the app was not listening, you would see "refused" at once.')],
  },
];
