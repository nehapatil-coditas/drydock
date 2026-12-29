import { linuxLabs, gitLabs } from './foundations.js';
import { dockerLabs, k8sLabs, APPS } from './containers.js';
import { cicdLabs, terraformLabs, monitoringLabs, cartFiles, httpMetrics, promService } from './delivery.js';
import { writeLabs } from './terraform.js';
import { withWriting } from './kubernetes.js';
import { incidents as drills } from './incidents.js';
import { awsLabs, awsIncidents } from './aws.js';
import { World } from '../sim/world.js';
import { newCluster } from '../sim/k8s.js';
import { makeService } from '../sim/linux.js';
import { seedRepo } from '../sim/git.js';

export const TRACKS = [
  { id: 'linux', name: 'Linux', blurb: 'Files, permissions, logs and services', labs: linuxLabs },
  { id: 'git', name: 'Git', blurb: 'Commits, conflicts, undo and teamwork', labs: gitLabs },
  { id: 'docker', name: 'Docker', blurb: 'Images, networks, volumes and Compose', labs: dockerLabs },
  { id: 'kubernetes', name: 'Kubernetes', blurb: 'Writing YAML, Deployments, Services, storage and Jobs', labs: withWriting(k8sLabs) },
  { id: 'cicd', name: 'CI/CD', blurb: 'Pipelines, gates and delivery', labs: cicdLabs },
  { id: 'aws', name: 'AWS', blurb: 'Access, files, servers, networks and functions', labs: awsLabs },
  { id: 'terraform', name: 'Terraform', blurb: 'Writing code, plans, state and refactoring', labs: [terraformLabs[0], ...writeLabs, ...terraformLabs.slice(1)] },
  { id: 'monitoring', name: 'Monitoring', blurb: 'PromQL and alerts worth waking up for', labs: monitoringLabs },
];
for (const t of TRACKS) for (const l of t.labs) l.track = t.id;
const incidents = [...drills, ...awsIncidents];
for (const i of incidents) i.track = 'incident';

const APP = '/home/dev/app';
export const sandbox = {
  id: 'sandbox', track: 'sandbox', title: 'Open sandbox', steps: [],
  intro: ['No goals and no checks. You have a server with nginx, a Git repository with a remote, Docker, a two-node Kubernetes cluster, an empty AWS account and Prometheus.', 'Break things. Undo steps back one command, and Reset gives you a fresh world.'],
  world: () => ({
    cwd: APP, k8s: newCluster(), apps: APPS,
    services: { nginx: makeService('nginx', { desc: 'A high performance web server', user: 'www-data', root: '/var/www/html', portFrom: { file: '/etc/nginx/nginx.conf', re: '^\\s*listen\\s+(\\d+)' } }), prometheus: promService() },
    metrics: httpMetrics([{ service: 'web', ok: 120, err: 0.1, fast: 0.97 }, { service: 'checkout', ok: 9, err: 1, fast: 0.9 }]),
    files: { '/etc/nginx/nginx.conf': 'http {\n  server {\n    listen 80;\n    root /var/www/html;\n  }\n}\n', '/var/www/html/index.html': '<h1>Sandbox</h1>\n', '/etc/prometheus/rules': null, '/home/dev/infra/main.tf': 'provider "aws" {\n  region = "eu-west-1"\n}\n\nresource "aws_vpc" "main" {\n  cidr_block = "10.0.0.0/16"\n}\n' },
  }),
  setup: (w) => { seedRepo(w, APP, [{ msg: 'Start the app', files: { ...cartFiles, 'server.js': "const http = require('http');\nhttp.createServer((req, res) => res.end('Hello from the sandbox')).listen(3000);\n", Dockerfile: 'FROM node:22-alpine\nWORKDIR /app\nCOPY . .\nCMD ["node", "server.js"]\n', '.github/workflows/ci.yml': 'name: ci\non: [push]\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n      - run: npm ci\n      - run: npm test\n' } }], { url: 'git@drydock.example:you/app.git' }); },
};

export { incidents };
export { BREAKS } from './breaks.js';
export const ALL = [...TRACKS.flatMap((t) => t.labs), ...incidents];
export const byId = (id) => (id === 'sandbox' ? sandbox : ALL.find((l) => l.id === id));

export function createWorld(lab) {
  const w = new World(lab.world());
  lab.setup?.(w);
  w.lastCode = 0;
  return w;
}

// An action is a command line or { edit, content, root?, after? }. Sessions and tests replay actions through here.
export function act(w, a) {
  if (typeof a === 'string') return w.exec(a);
  saveFile(w, a.edit, a.content, a.root);
  return w.exec(a.after ?? 'true');
}

// Saves a file from the editor, with the same permission checks the shell applies.
export function saveFile(w, path, content, root) {
  const prev = w.fs.user;
  if (root) w.fs.user = 'root';
  try { w.fs.mkdirp(path.slice(0, path.lastIndexOf('/')) || '/', w.user); w.fs.write(path, content); } finally { w.fs.user = prev; }
}
