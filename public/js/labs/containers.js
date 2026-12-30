// Docker and Kubernetes labs.
import { newCluster, endpoints } from '../sim/k8s.js';
import { findImage, dockerignore } from '../sim/docker.js';

const H = '/home/dev';
const file = (w, p) => w.fs.get(p)?.c ?? '';
const box = (w, n) => w.docker.containers.find((c) => c.name === n);
// True when the text was printed as lines of its own, also when one command line printed more than that.
const printed = (outs, text) => outs.some((s) => `\n${s}\n`.includes(`\n${text.trim()}\n`));
const COPY_ALL = /^(COPY|ADD)\s+(--\S+\s+)*\.\/?\s/mi;
const get = (w, url) => { const r = w.http(url); return r.code === 200 ? r.body : ''; };

const SERVER = `const http = require('http');
const express = require('express');

http.createServer((req, res) => res.end('Hello from the shop')).listen(3000);
`;
const PKG = '{\n  "name": "shop",\n  "version": "1.0.0",\n  "scripts": { "start": "node server.js" },\n  "dependencies": { "express": "4.21.1" }\n}\n';

const COMPOSE_APP = `const http = require('http');
const url = required('DATABASE_URL');

http.createServer((req, res) => res.end('Orders service connected')).listen(3000);
`;

// Any greeting counts: the learner may have changed it already.
const serves = (w) => get(w, 'http://localhost:3000') !== '';

export const dockerLabs = [
  {
    id: 'docker-run', title: 'Run your first container', level: 'beginner', minutes: 10,
    intro: ['An image is a packaged filesystem plus a command to run. A container is a running copy of an image, isolated from everything else on the machine.', 'Containers get their own network. To reach one from outside, publish a port with `-p host:container`.'],
    world: () => ({}),
    steps: [
      { do: 'Start an nginx web server in the background. Use the image `nginx:1.27-alpine`, name it `web`, and publish port 8080 on your machine to port 80 in the container.', hint: '`docker run -d --name web -p 8080:80 nginx:1.27-alpine`', solve: ['docker run -d --name web -p 8080:80 nginx:1.27-alpine'], check: (w) => box(w, 'web')?.status === 'running' && box(w, 'web').ports.some((p) => p.h === 8080 && p.c === 80), note: '`-d` runs it in the background. Docker downloaded the image because it was not on your machine yet.' },
      { do: 'Request the page from your machine.', hint: '`curl localhost:8080`', solve: ['curl localhost:8080'], check: (w) => w.saw(/Welcome to nginx/), note: 'Your request went to port 8080 on the host and was forwarded to port 80 in the container.' },
      { do: 'Look inside the running container: list `/usr/share/nginx/html`.', hint: '`docker exec web ls /usr/share/nginx/html`', solve: ['docker exec web ls /usr/share/nginx/html'], check: (w) => w.saw(/(^|\s)index\.html\s*$/m), note: '`docker exec` runs a command in a container that is already running. `docker exec -it web sh` gives you a shell.' },
      { do: 'Stop and remove the container. Then list all containers to confirm it is gone.', hint: '`docker stop web`, `docker rm web`, `docker ps -a`', solve: ['docker stop web', 'docker rm web', 'docker ps -a'], check: (w) => !box(w, 'web') && w.docker.images.length > 0, note: 'The image is still on disk, so the next start is instant. Containers are disposable. Images are the thing you keep.' },
    ],
  },
  {
    id: 'docker-build', title: 'Write a Dockerfile that builds fast', level: 'beginner', minutes: 15,
    intro: ['A Dockerfile is a recipe. Each instruction creates a layer, and Docker reuses a layer when nothing it depends on has changed.', 'Order matters. Put what changes rarely at the top and your source code near the bottom.'],
    world: () => ({ cwd: `${H}/shop`, files: { [`${H}/shop/server.js`]: SERVER, [`${H}/shop/package.json`]: PKG, [`${H}/shop/package-lock.json`]: '{ "lockfileVersion": 3 }\n', [`${H}/shop/Dockerfile`]: '# Base image\nFROM node:22-alpine\n\nWORKDIR /app\nCOPY . .\n\n# TODO: install dependencies\n\nCMD ["node", "server.js"]\n' } }),
    steps: [
      { do: 'Build the image as `shop:1` and run it as a container named `shop` on port 3000. Find out why it stops.', hint: '`docker build -t shop:1 .`, `docker run -d --name shop -p 3000:3000 shop:1`, then `docker logs shop`', solve: ['docker build -t shop:1 .', 'docker run -d --name shop -p 3000:3000 shop:1', 'docker logs shop'], check: (w) => w.saw(/Cannot find module 'express'/) || serves(w), note: 'A container lives as long as its main process. When one exits immediately, `docker logs` is the first place to look.' },
      { do: 'Edit the `Dockerfile` to install dependencies with `npm ci`. Rebuild as `shop:2` and replace the container.', hint: 'Add `RUN npm ci` after the COPY line. Remove the old container with `docker rm -f shop`.', solve: [{ edit: `${H}/shop/Dockerfile`, content: 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nRUN npm ci\nCMD ["node", "server.js"]\n' }, 'docker build -t shop:2 .', 'docker rm -f shop', 'docker run -d --name shop -p 3000:3000 shop:2', 'curl localhost:3000'], check: serves, note: '`npm ci` installs exactly what the lock file says, so every build gets the same versions.' },
      { do: 'Now make rebuilds fast. Copy only `package.json` and `package-lock.json` before `npm ci`, and copy the source after it. Build it as `shop:3`.', hint: '`COPY package*.json ./`, then `RUN npm ci`, then `COPY . .`', solve: [{ edit: `${H}/shop/Dockerfile`, content: 'FROM node:22-alpine\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci\nCOPY . .\nCMD ["node", "server.js"]\n' }, 'docker build -t shop:3 .'], check: (w) => { const d = file(w, `${H}/shop/Dockerfile`); const ci = d.search(/^RUN .*npm (ci|clean-install)\b/mi); return !!findImage(w, 'shop:3') && ci > 0 && !COPY_ALL.test(d.slice(0, ci)) && /^(COPY|ADD)\s/mi.test(d.slice(ci)); }, note: 'With this order, changing source code no longer invalidates the dependency layer.' },
      { do: 'Prove it. Change the greeting in `server.js`, rebuild as `shop:4`, and look for CACHED on the `npm ci` step.', hint: '`sed -i "s/Hello/Welcome/" server.js`, then `docker build -t shop:4 .`', solve: ['sed -i s/Hello/Welcome/ server.js', 'docker build -t shop:4 .'], check: (w) => !!findImage(w, 'shop:4') && w.seen.some((s) => /CACHED RUN .*npm (ci|clean-install)\b/i.test(s) && /shop:4/.test(s)) && file(w, `${H}/shop/server.js`) !== SERVER, note: 'On a real project this turns a two-minute rebuild into a two-second one, dozens of times a day.' },
    ],
  },
  {
    id: 'docker-slim', title: 'Shrink and harden an image', level: 'intermediate', minutes: 15,
    intro: ['Everything in an image is downloaded on every deploy and is something an attacker can use. Build tools belong in the build, not in production.', 'A multi-stage build compiles in one image and copies only the result into a second, small one.'],
    world: () => ({ cwd: `${H}/site`, files: { [`${H}/site/index.html`]: '<h1>Drydock storefront</h1>\n', [`${H}/site/src/main.js`]: 'render();\n', [`${H}/site/package.json`]: PKG.replace('"start": "node server.js"', '"build": "vite build"'), [`${H}/site/package-lock.json`]: '{ "lockfileVersion": 3 }\n', [`${H}/site/.git/objects/pack`]: { c: '', s: 48e6 }, [`${H}/site/Dockerfile`]: 'FROM node:22\nWORKDIR /app\nCOPY . .\nRUN npm ci\nRUN npm run build\nCMD ["npx", "serve", "dist"]\n' } }),
    steps: [
      { do: 'Build the current Dockerfile as `site:big`, then check its size and which layers are responsible.', hint: '`docker build -t site:big .`, `docker images`, `docker history site:big`', solve: ['docker build -t site:big .', 'docker images', 'docker history site:big'], check: (w) => !!findImage(w, 'site:big') && w.saw(/CREATED BY/), note: 'Over a gigabyte to serve one HTML page. The base image and dev dependencies account for nearly all of it.' },
      { do: 'Keep the `.git` directory and `node_modules` out of the build by creating a `.dockerignore`.', hint: 'One entry per line. `printf ".git\\nnode_modules\\n" > .dockerignore`', solve: ['printf ".git\\nnode_modules\\n" > .dockerignore'], check: (w) => { const skip = dockerignore(file(w, `${H}/site/.dockerignore`)); return skip('.git/objects/pack') && skip('node_modules/vite/index.js') && !['package.json', 'package-lock.json', 'index.html', 'src/main.js'].some(skip); }, note: '`.git` holds your whole history, including anything deleted from it. It should never ship.' },
      { do: 'Rewrite the Dockerfile with two stages: build with `node:22-alpine`, then copy `/app/dist` into `nginx:1.27-alpine` at `/usr/share/nginx/html`. Build it as `site:slim`. It must be under 100 MB.', hint: 'Name the first stage: `FROM node:22-alpine AS build`. In the second: `COPY --from=build /app/dist /usr/share/nginx/html`.', solve: [{ edit: `${H}/site/Dockerfile`, content: 'FROM node:22-alpine AS build\nWORKDIR /app\nCOPY package*.json ./\nRUN npm ci\nCOPY . .\nRUN npm run build\n\nFROM nginx:1.27-alpine\nCOPY --from=build /app/dist /usr/share/nginx/html\n' }, 'docker build -t site:slim .', 'docker images'], check: (w) => { const i = findImage(w, 'site:slim'); return !!i && i.size < 100e6 && Object.keys(i.files).some((p) => p.endsWith('html/index.html')) && !Object.keys(i.files).some((p) => p.includes('node_modules')); }, note: 'More than 20 times smaller. Only the last stage ends up in the image, and everything before it is discarded.' },
      { do: 'Run `site:slim` as a container named `site` on port 8080 and check that it serves the storefront.', hint: '`docker run -d --name site -p 8080:80 site:slim`, then `curl localhost:8080`', solve: ['docker run -d --name site -p 8080:80 site:slim', 'curl localhost:8080'], check: (w) => /storefront/.test(get(w, 'http://localhost:8080')), note: 'Always check that the small image still works. Removing one file too many is easy.' },
    ],
  },
  {
    id: 'docker-network', title: 'Connect containers and keep their data', level: 'intermediate', minutes: 15,
    intro: ['Containers on the same user-defined network find each other by name. On the default network they cannot, which surprises almost everyone once.', 'Anything written inside a container disappears with it. A volume lives outside the container and can be attached to the next one.'],
    world: () => ({}),
    steps: [
      { do: 'Create a network named `shopnet` and start a web server named `api` on it using `nginx:1.27-alpine`. Do not publish any ports.', hint: '`docker network create shopnet`, then `docker run -d --name api --network shopnet nginx:1.27-alpine`', solve: ['docker network create shopnet', 'docker run -d --name api --network shopnet nginx:1.27-alpine'], check: (w) => box(w, 'api')?.status === 'running' && box(w, 'api').nets.includes('shopnet') && !box(w, 'api').ports.length, note: 'With no published port, only containers on `shopnet` can reach it. That is what you want for internal services.' },
      { do: 'Reach `http://api` by name from a second, temporary container on the same network.', hint: '`docker run --rm --network shopnet alpine:3.20 wget -qO- http://api`', solve: ['docker run --rm --network shopnet alpine:3.20 wget -qO- http://api'], check: (w) => w.saw(/Welcome to nginx/), note: 'Docker runs a small DNS server on every user-defined network. Try it without `--network` and the name will not resolve.' },
      { do: 'Start a container named `store` from `alpine:3.20` running `sleep 3600`, with a volume named `shopdata` mounted at `/data`. Write anything to `/data/orders.txt`.', hint: '`docker run -d --name store -v shopdata:/data alpine:3.20 sleep 3600`, then `docker exec store sh -c "echo order-1 > /data/orders.txt"`', solve: ['docker run -d --name store -v shopdata:/data alpine:3.20 sleep 3600', 'docker exec store sh -c "echo order-1 > /data/orders.txt"'], check: (w) => !!w.docker.volumes.shopdata?.files['/orders.txt'], note: 'The file is in the volume, not in the container.' },
      { do: 'Destroy `store`. Then read the file from a brand-new container that uses the same volume.', hint: '`docker rm -f store`, then `docker run --rm -v shopdata:/data alpine:3.20 cat /data/orders.txt`', solve: ['docker rm -f store', 'docker run --rm -v shopdata:/data alpine:3.20 cat /data/orders.txt'], check: (w) => !box(w, 'store') && !!w.docker.volumes.shopdata?.files['/orders.txt'] && printed(w.since(/^store\s*$/m), w.docker.volumes.shopdata.files['/orders.txt']), note: 'This is how you upgrade a database container without losing the database.' },
    ],
  },
  {
    id: 'docker-compose', title: 'Describe a whole stack with Compose', level: 'intermediate', minutes: 14,
    intro: ['Long `docker run` commands do not belong in anyone’s memory. Compose describes services, networks and volumes in one file you can review and commit.', 'Compose creates a network for the project, and each service is reachable by its service name.'],
    world: () => ({ cwd: `${H}/orders`, files: { [`${H}/orders/api/server.js`]: COMPOSE_APP, [`${H}/orders/api/Dockerfile`]: 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nCMD ["node", "server.js"]\n', [`${H}/orders/compose.yaml`]: 'services:\n  api:\n    build: ./api\n    ports:\n      - "3000:3000"\n    environment:\n      DATABASE_URL: postgres://app:practice@db:5432/orders\n' } }),
    steps: [
      { do: 'Bring the stack up in the background and find out why `api` is not running.', hint: '`docker compose up -d`, then `docker compose logs api`', solve: ['docker compose up -d', 'docker compose logs api'], check: (w) => w.saw(/failed for db:5432/) || /connected/.test(get(w, 'http://localhost:3000')), note: 'The app expects a host named `db`, and no such service exists yet.' },
      { do: 'Add a `db` service that uses `postgres:16-alpine` with `POSTGRES_PASSWORD` set to `practice`, and make `api` start after it.', hint: 'Under `services:` add `db:` with `image:` and `environment:`. Under `api:` add `depends_on: [db]`.', solve: [{ edit: `${H}/orders/compose.yaml`, content: 'services:\n  api:\n    build: ./api\n    ports:\n      - "3000:3000"\n    environment:\n      DATABASE_URL: postgres://app:practice@db:5432/orders\n    depends_on: [db]\n  db:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_PASSWORD: practice\n' }, 'docker compose up -d', 'docker compose ps'], check: (w) => /connected/.test(get(w, 'http://localhost:3000')), note: 'In production, also add a healthcheck and `condition: service_healthy`. Started does not mean ready.' },
      { do: 'Orders must survive `docker compose down`. Give `db` a named volume at `/var/lib/postgresql/data` and apply it.', hint: 'Add `volumes: [dbdata:/var/lib/postgresql/data]` to `db`, and a top-level `volumes:` section that lists `dbdata:`.', solve: [{ edit: `${H}/orders/compose.yaml`, content: 'services:\n  api:\n    build: ./api\n    ports:\n      - "3000:3000"\n    environment:\n      DATABASE_URL: postgres://app:practice@db:5432/orders\n    depends_on: [db]\n  db:\n    image: postgres:16-alpine\n    environment:\n      POSTGRES_PASSWORD: practice\n    volumes:\n      - dbdata:/var/lib/postgresql/data\nvolumes:\n  dbdata:\n' }, 'docker compose up -d'], check: (w) => { const d = w.docker.containers.find((c) => c.service === 'db' && c.status === 'running'); return !!d?.mounts.some((m) => m.type === 'volume' && m.dst === '/var/lib/postgresql/data') && /connected/.test(get(w, 'http://localhost:3000')); }, note: '`down` keeps named volumes. `down -v` deletes them, so think before adding that flag.' },
    ],
  },
];

// ---- Kubernetes -------------------------------------------------------------------------------

const dep = (w, n, ns = 'default') => w.k8s.objs[`Deployment/${ns}/${n}`];
const pods = (w, d, ns = 'default') => w.k8s.pods.filter((p) => p.deploy === d && p.ns === ns);
const ready = (w, d, n) => { const p = pods(w, d); return p.length === n && p.every((x) => x.ready); };
const svc = (w, n) => w.k8s.objs[`Service/default/${n}`];

const deployYaml = (name, image, replicas, extra = '') => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}
spec:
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
${extra}`;
const svcYaml = (name, port, target, app = name) => `apiVersion: v1
kind: Service
metadata:
  name: ${name}
spec:
  selector:
    app: ${app}
  ports:
    - port: ${port}
      targetPort: ${target}
`;

export const APPS = {
  'shop/web:1.0': { port: 8080, body: 'shop web 1.0\n', mem: 60, logs: ['listening on :8080'], paths: ['/', '/healthz'] },
  'shop/web:1.1': { port: 8080, body: 'shop web 1.1\n', mem: 60, logs: ['listening on :8080'], paths: ['/', '/healthz'] },
  'shop/web:1.2': { port: 9090, body: 'shop web 1.2\n', mem: 60, logs: ['config: port changed to 9090', 'listening on :9090'], paths: ['/', '/healthz'] },
  'shop/api:2.0': { port: 8080, body: 'orders api\n', mem: 90, needs: ['DB_HOST', 'DB_PASSWORD'], logs: ['connected to database', 'listening on :8080'] },
  'shop/payments:1.0': { port: 8080, body: 'payments ok\n', mem: 40, logs: ['listening on :8080'] },
  'shop/catalog:3.1': { port: 8080, body: 'catalog ok\n', mem: 180, logs: ['starting catalog 3.1'] },
  'shop/reports:1.4': { port: 8080, body: 'reports ok\n', mem: 80, boot: 45, paths: ['/', '/healthz'], logs: ['warming caches, this takes about 45s'] },
  'shop/checkout:7.1': { port: 8080, body: 'checkout 7.1\n', mem: 60, logs: ['listening on :8080'] },
  'shop/checkout:7.2': { port: 8080, body: 'checkout 7.2\n', mem: 60, logs: ['listening on :8080', 'ERROR tax service v2 returned 500'] },
};
const M = `${H}/manifests`;

export const k8sLabs = [
  {
    id: 'k8s-deploy', title: 'Deploy, break and watch it heal', level: 'beginner', minutes: 12,
    intro: ['You do not tell Kubernetes to start containers. You tell it what should exist, and it keeps working to make that true.', 'A Pod is one running copy of your app. A Deployment says how many copies there should be and replaces any that go missing.'],
    world: () => ({ k8s: newCluster(), apps: APPS }),
    steps: [
      { do: 'Create a Deployment named `web` with the image `shop/web:1.0`.', hint: '`kubectl create deployment web --image=shop/web:1.0`', solve: ['kubectl create deployment web --image=shop/web:1.0'], check: (w) => dep(w, 'web')?.spec.template.spec.containers[0].image === 'shop/web:1.0' && pods(w, 'web').some((p) => p.ready), note: 'The Deployment created a ReplicaSet, which created a Pod. See all three with `kubectl get deploy,rs,pods`.' },
      { do: 'Scale it to 3 replicas and see which nodes the Pods landed on.', hint: '`kubectl scale deployment web --replicas=3`, then `kubectl get pods -o wide`', solve: ['kubectl scale deployment web --replicas=3', 'kubectl get pods -o wide'], check: (w) => ready(w, 'web', 3) && w.saw(/(NODE\b|Node: |nodeName: )[\s\S]*node-b/), note: 'The scheduler spread them across nodes, so losing one machine does not take the app down.' },
      { do: 'Delete one of the Pods, then list Pods again.', hint: 'Copy a name from `kubectl get pods`, then `kubectl delete pod <name>`.', solve: ['kubectl delete pod $(kubectl get pods -o jsonpath={.items[0].metadata.name})', 'kubectl get pods'], check: (w) => w.saw(/pod "web-[\w-]+" deleted/) && ready(w, 'web', 3), note: 'There are still three. The controller saw two, wanted three, and made another. Nobody was paged.' },
      { do: 'Read the logs of the app without looking up a Pod name.', hint: '`kubectl logs deploy/web`', solve: ['kubectl logs deploy/web'], check: (w) => w.saw(/listening on :8080/), note: 'Pod names change all the time, so get used to addressing them through their Deployment or labels.' },
    ],
  },
  {
    id: 'k8s-service', title: 'Give Pods a stable address', level: 'beginner', minutes: 12,
    intro: ['Pods come and go, and each new one gets a new IP address. A Service is a fixed name in front of whichever Pods match its label selector.', '`port` is what clients connect to. `targetPort` is where the container listens. Mixing them up is one of the most common Kubernetes mistakes.'],
    world: () => ({ cwd: M, k8s: newCluster({ manifests: [deployYaml('web', 'shop/web:1.0', 2)] }), apps: APPS, files: { [`${M}/service.yaml`]: svcYaml('web', 80, 80, 'website') } }),
    steps: [
      { do: 'Apply `service.yaml`, then see whether the Service found any Pods.', hint: '`kubectl apply -f service.yaml`, then `kubectl get endpoints web`', solve: ['kubectl apply -f service.yaml', 'kubectl get endpoints web'], check: (w) => !!svc(w, 'web') && (w.saw(/web\s+<none>|web-\w+\s+IPv4\s+<unset>|Endpoints:\s+(<none>|$)/m) || endpoints(w, svc(w, 'web')).length === 2), note: 'No endpoints means the selector matches no ready Pods. The Service exists but leads nowhere.' },
      { do: 'Compare the Pod labels with the Service selector, and fix the selector in `service.yaml`.', hint: '`kubectl get pods --show-labels`. The Pods have `app=web`. Edit the file and apply it again.', solve: ['kubectl get pods --show-labels', 'sed -i "s/app: website/app: web/" service.yaml', 'kubectl apply -f service.yaml', 'kubectl get endpoints web'], check: (w) => svc(w, 'web') && endpoints(w, svc(w, 'web')).length === 2, note: 'Now there are two endpoints. But look at the port they use.' },
      { do: 'Call the Service from inside the cluster with a temporary Pod. It will be refused.', hint: '`kubectl run probe --rm -it --image=busybox:1.36 -- wget -qO- http://web`', solve: ['kubectl run probe --rm -it --image=busybox:1.36 -- wget -qO- http://web'], check: (w) => w.saw(/Connection refused/) || w.saw(/shop web 1\.0/), note: 'Refused means the packet reached a Pod and nothing was listening on that port.' },
      { do: 'The app listens on 8080. Fix `targetPort` and make the same request succeed.', hint: 'Keep `port: 80`. Change `targetPort: 80` to `targetPort: 8080`.', solve: ['sed -i "s/targetPort: 80/targetPort: 8080/" service.yaml', 'kubectl apply -f service.yaml', 'kubectl run probe --rm -it --image=busybox:1.36 -- wget -qO- http://web'], check: (w) => svc(w, 'web')?.spec.ports[0].port === 80 && w.saw(/shop web 1\.0/), note: 'Debug Services in this order: endpoints, then selector, then targetPort. It finds nearly every problem.' },
    ],
  },
  {
    id: 'k8s-config', title: 'Configuration and secrets', level: 'intermediate', minutes: 14,
    intro: ['The same image should run in every environment. What differs, such as hostnames and passwords, comes from ConfigMaps and Secrets.', 'Secret values are base64 encoded, not encrypted. Protect them by limiting who can read them and by encrypting cluster storage.'],
    world: () => ({ cwd: M, k8s: newCluster(), apps: APPS, files: { [`${M}/api.yaml`]: deployYaml('api', 'shop/api:2.0', 2, '          envFrom:\n            - configMapRef:\n                name: api-config\n') } }),
    steps: [
      { do: 'Apply `api.yaml` and find out why the Pods do not start.', hint: '`kubectl apply -f api.yaml`, `kubectl get pods`, `kubectl describe pods`', solve: ['kubectl apply -f api.yaml', 'kubectl get pods', 'kubectl describe pods'], check: (w) => w.saw(/configmap "api-config" not found/) || !!w.k8s.objs['ConfigMap/default/api-config'], note: '`CreateContainerConfigError` means a referenced ConfigMap or Secret, or a key in it, is missing.' },
      { do: 'Create the ConfigMap `api-config` with `DB_HOST` set to `db.internal`.', hint: '`kubectl create configmap api-config --from-literal=DB_HOST=db.internal`', solve: ['kubectl create configmap api-config --from-literal=DB_HOST=db.internal', 'kubectl get pods', 'kubectl logs deploy/api'], check: (w) => w.k8s.objs['ConfigMap/default/api-config']?.data?.DB_HOST === 'db.internal', note: 'The Pods get further now, then crash. `kubectl logs` shows that the app also needs `DB_PASSWORD`.' },
      { do: 'Create a Secret named `api-secret` with a `DB_PASSWORD`, and load it in `api.yaml` with a second `envFrom` entry.', hint: '`kubectl create secret generic api-secret --from-literal=DB_PASSWORD=practice`. In the YAML add `- secretRef:` with `name: api-secret` next to the configMapRef.', solve: ['kubectl create secret generic api-secret --from-literal=DB_PASSWORD=practice', { edit: `${M}/api.yaml`, content: deployYaml('api', 'shop/api:2.0', 2, '          envFrom:\n            - configMapRef:\n                name: api-config\n            - secretRef:\n                name: api-secret\n') }, 'kubectl apply -f api.yaml'], check: (w) => ready(w, 'api', 2) && !!w.k8s.objs['Secret/default/api-secret']?.data?.DB_PASSWORD, note: 'Both Pods are ready. Never put the password in `api.yaml` itself, because that file goes into Git.' },
      { do: 'See for yourself that a Secret is only encoded. Read the password back in plain text.', hint: '`kubectl get secret api-secret -o jsonpath={.data.DB_PASSWORD} | base64 -d`', solve: ['kubectl get secret api-secret -o jsonpath={.data.DB_PASSWORD} | base64 -d'], check: (w) => { const s = w.k8s.objs['Secret/default/api-secret']; try { const t = atob(s.data.DB_PASSWORD); return printed(w.seen, t) || printed(w.seen, `DB_PASSWORD=${t}`); } catch { return false; } }, note: 'Anyone who can run that command has your password. Restrict access to Secrets with RBAC.' },
    ],
  },
  {
    id: 'k8s-rollout', title: 'Release without downtime, and back out', level: 'intermediate', minutes: 15,
    intro: ['A rolling update replaces Pods a few at a time. It only moves forward when the new Pods report ready, so readiness probes are what make it safe.', 'Without a probe, Kubernetes counts a Pod as ready the moment its process starts, even if it cannot serve a single request.'],
    world: () => ({ cwd: M, k8s: newCluster({ manifests: [deployYaml('web', 'shop/web:1.0', 4), svcYaml('web', 80, 8080)] }), apps: APPS, files: { [`${M}/web.yaml`]: deployYaml('web', 'shop/web:1.0', 4) } }),
    steps: [
      { do: 'Add a readiness probe to `web.yaml` that requests `/healthz` on port 8080, and apply it.', hint: 'Under the container, at the same level as `image:`, add `readinessProbe:` with `httpGet:` containing `path: /healthz` and `port: 8080`.', solve: [{ edit: `${M}/web.yaml`, content: deployYaml('web', 'shop/web:1.0', 4, '          readinessProbe:\n            httpGet:\n              path: /healthz\n              port: 8080\n') }, 'kubectl apply -f web.yaml', 'kubectl rollout status deploy/web'], check: (w) => { const c = dep(w, 'web').spec.template.spec.containers[0]; return c.readinessProbe?.httpGet?.port === 8080 && ready(w, 'web', 4); }, note: 'From now on, a Pod gets traffic only after it answers `/healthz`.' },
      { do: 'Release version `shop/web:1.1`.', hint: '`kubectl set image deploy/web web=shop/web:1.1`', solve: ['kubectl set image deploy/web web=shop/web:1.1', 'kubectl rollout status deploy/web'], check: (w) => dep(w, 'web').spec.template.spec.containers[0].image === 'shop/web:1.1' && ready(w, 'web', 4), note: 'New Pods became ready before old ones were removed, so users saw no gap.' },
      { do: 'Release `shop/web:1.2` and look at the Pods. Something is wrong with this one.', hint: '`kubectl set image deploy/web web=shop/web:1.2`, then `kubectl get pods` and `kubectl describe pods`', solve: ['kubectl set image deploy/web web=shop/web:1.2', 'kubectl get pods', 'kubectl describe pods'], check: (w) => w.saw(/Readiness probe failed/) || (dep(w, 'web').spec.template.spec.containers[0].image === 'shop/web:1.2' && /web-\S+\s+0\/1/.test(w.seen.at(-1))), note: 'Version 1.2 listens on another port, so it never becomes ready. The rollout has stalled with most 1.1 Pods still serving.' },
      { do: 'Return to the last good version.', hint: '`kubectl rollout undo deploy/web`', solve: ['kubectl rollout undo deploy/web', 'kubectl rollout status deploy/web'], check: (w) => dep(w, 'web').spec.template.spec.containers[0].image === 'shop/web:1.1' && ready(w, 'web', 4), note: 'Customers never noticed. Without the probe, all four Pods would have been replaced by broken ones.' },
    ],
  },
  {
    id: 'k8s-netpol', title: 'Lock down traffic between Pods', level: 'advanced', minutes: 15,
    intro: ['By default every Pod can talk to every other Pod. If one is compromised, the attacker can reach everything.', 'A NetworkPolicy selects Pods and lists who may connect. As soon as one policy selects a Pod for ingress, anything not listed is dropped.'],
    world: () => ({ cwd: M, k8s: newCluster({ manifests: [deployYaml('payments', 'shop/payments:1.0', 2), svcYaml('payments', 80, 8080), deployYaml('web', 'shop/web:1.0', 1), deployYaml('blog', 'nginx:1.27', 1)] }), apps: APPS }),
    steps: [
      { do: 'Show the problem: reach the `payments` Service from the `blog` Pod, which has no business calling it.', hint: '`kubectl exec deploy/blog -- curl -s http://payments`', solve: ['kubectl exec deploy/blog -- curl -s http://payments'], check: (w) => w.saw(/payments ok/), note: 'The blog is the most exposed part of the site, and it can talk straight to payments.' },
      { do: 'Write `deny.yaml`: a NetworkPolicy that selects `app: payments` and allows no ingress. Apply it.', hint: 'Use `apiVersion: networking.k8s.io/v1`, `podSelector.matchLabels.app: payments` and `policyTypes: [Ingress]`. Leave `ingress` out.', solve: [{ edit: `${M}/deny.yaml`, content: 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: payments\nspec:\n  podSelector:\n    matchLabels:\n      app: payments\n  policyTypes: [Ingress]\n' }, 'kubectl apply -f deny.yaml', 'kubectl exec deploy/blog -- curl -s -S http://payments'], check: (w) => Object.values(w.k8s.objs).some((o) => o.kind === 'NetworkPolicy' && o.spec.podSelector?.matchLabels?.app === 'payments') && w.runArgv(['kubectl', 'exec', 'deploy/blog', '--', 'curl', '-s', 'http://payments']).code !== 0, note: 'The request now times out. Dropped traffic looks like a slow network, so remember policies when you debug timeouts.' },
      { do: 'The storefront must still work. Allow ingress to `payments` only from Pods labelled `app: web`.', hint: 'Add `ingress:` with one item whose `from:` contains `- podSelector: {matchLabels: {app: web}}`.', solve: [{ edit: `${M}/deny.yaml`, content: 'apiVersion: networking.k8s.io/v1\nkind: NetworkPolicy\nmetadata:\n  name: payments\nspec:\n  podSelector:\n    matchLabels:\n      app: payments\n  policyTypes: [Ingress]\n  ingress:\n    - from:\n        - podSelector:\n            matchLabels:\n              app: web\n' }, 'kubectl apply -f deny.yaml', 'kubectl exec deploy/web -- curl -s http://payments'], check: (w) => { const t = (d) => w.runArgv(['kubectl', 'exec', `deploy/${d}`, '--', 'curl', '-s', 'http://payments']).code; return t('web') === 0 && t('blog') !== 0; }, note: 'In a real cluster, check that your network plugin enforces policies. Some accept them and silently do nothing.' },
    ],
  },
];
export { deployYaml, svcYaml };
