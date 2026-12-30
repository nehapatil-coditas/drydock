// Decides how a containerized process behaves by reading its real source, environment and dependencies.
import { splitArgs } from './shell.js';

export const HUB = {
  'node:22': { size: 1120e6 }, 'node:22-slim': { size: 226e6 }, 'node:22-alpine': { size: 155e6 },
  'python:3.12': { size: 1020e6 }, 'python:3.12-slim': { size: 124e6 }, 'golang:1.23': { size: 840e6 },
  'alpine:3.20': { size: 7.8e6 }, 'ubuntu:24.04': { size: 78e6 }, 'busybox:1.36': { size: 4.3e6 },
  'nginx:1.27': { size: 192e6, app: 'nginx' }, 'nginx:1.26': { size: 188e6, app: 'nginx' }, 'nginx:1.27-alpine': { size: 48e6, app: 'nginx' }, 'nginx:1.26-alpine': { size: 47e6, app: 'nginx' },
  'postgres:16': { size: 432e6, app: 'postgres' }, 'postgres:16-alpine': { size: 275e6, app: 'postgres' },
  'curlimages/curl:latest': { size: 24e6, entrypoint: ['curl'] },
  'redis:7': { size: 117e6, app: 'redis' }, 'redis:7-alpine': { size: 41e6, app: 'redis' },
};
for (const n of ['nginx', 'redis', 'postgres', 'alpine', 'busybox', 'ubuntu', 'node', 'python']) {
  const k = Object.keys(HUB).find((x) => x.startsWith(n + ':'));
  HUB[`${n}:latest`] = HUB[k];
}

export const NGINX_ROOT = '/usr/share/nginx/html';
const BUILTIN = {
  nginx: { port: 80, cmd: ['nginx', '-g', 'daemon off;'], logs: ['/docker-entrypoint.sh: Configuration complete; ready for start up', 'start worker processes'], files: { [`${NGINX_ROOT}/index.html`]: '<h1>Welcome to nginx!</h1>\n' } },
  postgres: { port: 5432, cmd: ['postgres'], needs: 'POSTGRES_PASSWORD', logs: ['database system is ready to accept connections'] },
  redis: { port: 6379, cmd: ['redis-server'], logs: ['Ready to accept connections tcp'] },
};
export const builtin = (app) => BUILTIN[app];

// reach(host, port) says whether a dependency answers.
export function evalApp({ app, files, cmd, env, workdir = '/', reach }) {
  if (app && (!cmd?.length || cmd[0] === BUILTIN[app].cmd[0])) {
    const b = BUILTIN[app];
    if (b.needs && !env[b.needs]) return { ok: false, code: 1, logs: ['Error: Database is uninitialized and superuser password is not specified.', `       You must specify ${b.needs} to a non-empty value for the superuser.`] };
    return { ok: true, port: b.port, logs: b.logs, app };
  }
  let argv = cmd ?? [];
  if (argv[0] === 'sh' && argv[1] === '-c') argv = splitArgs(argv[2] ?? '');
  const [bin, arg] = argv;
  if (!bin) return { ok: false, code: 0, logs: [] };
  if (bin === 'sleep' || bin === 'tail') return { ok: true, logs: [] };
  if (bin === 'npm') {
    const pkg = files[`${workdir}/package.json`.replace('//', '/')];
    if (!pkg) return { ok: false, code: 254, logs: [`npm error enoent Could not read package.json: open '${workdir}/package.json'`] };
    const name = arg === 'run' ? argv[2] : arg;
    let s;
    try { s = JSON.parse(pkg).scripts?.[name]; } catch { return { ok: false, code: 1, logs: ['npm error JSON.parse Failed to parse package.json'] }; }
    if (!s) return { ok: false, code: 1, logs: [`npm error Missing script: "${name}"`] };
    return evalApp({ files, cmd: splitArgs(s), env, workdir, reach });
  }
  if (!['node', 'python', 'python3'].includes(bin)) return { ok: false, code: 0, logs: [], oneShot: true };
  const path = arg?.startsWith('/') ? arg : `${workdir === '/' ? '' : workdir}/${arg}`;
  const src = files[path];
  const bad = (...logs) => ({ ok: false, code: 1, logs });
  if (src == null) return bad('node:internal/modules/cjs/loader', `Error: Cannot find module '${path}'`);
  const dep = [...src.matchAll(/(?:require\(|from )['"]([a-z][\w-]*)['"]/g)].map((m) => m[1]).find((n) => !['http', 'fs', 'path', 'os', 'crypto', 'url'].includes(n));
  if (dep && !Object.keys(files).some((p) => p.startsWith(`${workdir}/node_modules/`))) return bad(`Error: Cannot find module '${dep}'`, `Require stack: - ${path}`);
  for (const [, name] of src.matchAll(/required\('(\w+)'\)/g)) {
    if (!env[name]) return bad(`Error: ${name} is required but was not set`, `    at required (${path}:3:9)`);
    const u = /:\/\/(?:[^@/]*@)?([\w.-]+)(?::(\d+))?/.exec(env[name]);
    if (u && !reach(u[1], Number(u[2] ?? 80))) return bad(`Error: getaddrinfo or connect failed for ${u[1]}:${u[2] ?? 80} (from ${name})`, `    at connect (${path})`);
  }
  const listen = /listen\((?:process\.env\.PORT\s*(?:\|\||\?\?)\s*)?(\d+)(?:,\s*'([\d.]+)')?/.exec(src);
  if (!listen) return { ok: false, code: 0, logs: ['done'], oneShot: true };
  const port = Number((/listen\(process\.env\.PORT/.test(src) && env.PORT) || listen[1]);
  const body = /(?:end|send)\((['"`])(.*?)\1\)/.exec(src)?.[2] ?? 'ok';
  return { ok: true, port, loopback: listen[2] === '127.0.0.1', body: body.replace(/\$\{process\.env\.(\w+)\}/g, (m, k) => env[k] ?? 'undefined') + '\n', logs: [`listening on ${listen[2] ?? '0.0.0.0'}:${port}`] };
}
