// Minimal Docker Engine API client over the local socket. No shell is involved, so no command can be injected.
import http from 'node:http';

export const IMAGE = 'drydock-real:1';
export const WORKSHOPS = ['shell', 'bash-backup', 'git-bisect', 'json-logs', 'runaway'];
const LABEL = 'dev.drydock.real';

const SOCKETS = process.platform === 'win32'
  ? ['//./pipe/dockerDesktopLinuxEngine', '//./pipe/docker_engine']
  : ['/var/run/docker.sock', `${process.env.HOME ?? ''}/.docker/run/docker.sock`];

export function containerSpec(workshop, owner = '0') {
  if (!WORKSHOPS.includes(workshop)) throw new Error('unknown workshop');
  return {
    Image: IMAGE,
    Cmd: ['/opt/drydock/start.sh', workshop],
    Tty: true, OpenStdin: true, StdinOnce: true, AttachStdin: true, AttachStdout: true, AttachStderr: true,
    User: '10001:10001',
    WorkingDir: '/home/learner',
    Env: ['TERM=xterm-256color', 'HOME=/home/learner', 'LANG=C.UTF-8'],
    Labels: { [LABEL]: owner },
    NetworkDisabled: true,
    HostConfig: {
      NetworkMode: 'none',
      ReadonlyRootfs: true,
      CapDrop: ['ALL'],
      SecurityOpt: ['no-new-privileges'],
      Memory: 268435456,
      MemorySwap: 268435456,
      NanoCpus: 1000000000,
      PidsLimit: 128,
      Tmpfs: { '/home/learner': 'rw,exec,nosuid,nodev,size=64m,uid=10001,gid=10001,mode=0700', '/tmp': 'rw,nosuid,nodev,size=32m,mode=1777' },
      AutoRemove: true,
      Init: true,
    },
  };
}

export class Engine {
  // The owner is the server's port, so two copies of the site never remove each other's containers.
  constructor(owner = '0', sockets = SOCKETS) { this.owner = String(owner); this.sockets = sockets; this.socketPath = null; }

  request(method, path, body, { socketPath = this.socketPath, timeout = 15000 } = {}) {
    return new Promise((resolve, reject) => {
      const data = body ? JSON.stringify(body) : null;
      const req = http.request({ socketPath, method, path: `/v1.43${path}`, timeout, headers: { Host: 'docker', ...(data ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}) } }, (res) => {
        const chunks = [];
        let size = 0;
        res.on('data', (c) => { size += c.length; if (size > 1_000_000) req.destroy(new Error('response too large')); else chunks.push(c); });
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode >= 400) { const e = new Error(`engine returned ${res.statusCode}`); e.status = res.statusCode; reject(e); return; }
          let json = null;
          try { json = JSON.parse(text); } catch { /* some endpoints return plain text or nothing */ }
          resolve({ status: res.statusCode, text, json });
        });
        res.on('error', reject);
      });
      req.on('timeout', () => req.destroy(new Error('engine timed out')));
      req.on('error', reject);
      req.end(data);
    });
  }

  async status() {
    for (const s of this.sockets) {
      try { await this.request('GET', '/_ping', null, { socketPath: s, timeout: 3000 }); this.socketPath = s; break; } catch { this.socketPath = null; }
    }
    if (!this.socketPath) return { engine: false, image: false };
    try { await this.request('GET', `/images/${encodeURIComponent(IMAGE)}/json`); return { engine: true, image: true }; } catch { return { engine: true, image: false }; }
  }

  // Removes containers left behind by an earlier crash. Only this server's own containers are touched.
  async sweep() {
    const { json } = await this.request('GET', `/containers/json?all=1&filters=${encodeURIComponent(JSON.stringify({ label: [`${LABEL}=${this.owner}`] }))}`);
    for (const c of json ?? []) await this.remove(c.Id);
    return json?.length ?? 0;
  }

  async open(workshop, { cols = 80, rows = 24 } = {}) {
    const { json } = await this.request('POST', '/containers/create', containerSpec(workshop, this.owner));
    const id = json.Id;
    try {
      const stream = await this.attach(id);
      await this.request('POST', `/containers/${id}/start`);
      await this.resize(id, cols, rows).catch(() => {});
      return { id, stream };
    } catch (e) { await this.remove(id); throw e; }
  }

  attach(id) {
    return new Promise((resolve, reject) => {
      const req = http.request({ socketPath: this.socketPath, method: 'POST', path: `/v1.43/containers/${id}/attach?stream=1&stdin=1&stdout=1&stderr=1`, headers: { Host: 'docker', Connection: 'Upgrade', Upgrade: 'tcp' } });
      const timer = setTimeout(() => req.destroy(new Error('attach timed out')), 10000);
      req.on('upgrade', (res, socket, head) => { clearTimeout(timer); if (head.length) socket.unshift(head); resolve(socket); });
      req.on('response', (res) => { clearTimeout(timer); res.resume(); reject(new Error(`attach returned ${res.statusCode}`)); });
      req.on('error', (e) => { clearTimeout(timer); reject(e); });
      req.end();
    });
  }

  resize(id, cols, rows) { return this.request('POST', `/containers/${id}/resize?h=${rows}&w=${cols}`); }

  async check(id, workshop) {
    const { json } = await this.request('POST', `/containers/${id}/exec`, { Cmd: ['timeout', '20', '/opt/drydock/check.sh', workshop], AttachStdout: true, AttachStderr: true, Tty: true, User: '10001:10001', WorkingDir: '/home/learner' });
    const { text } = await this.request('POST', `/exec/${json.Id}/start`, { Detach: false, Tty: true }, { timeout: 30000 });
    const info = await this.request('GET', `/exec/${json.Id}/json`);
    return { ok: info.json.ExitCode === 0, text: text.slice(0, 4000) };
  }

  async remove(id) { try { await this.request('DELETE', `/containers/${id}?force=1`); } catch { /* already gone */ } }
}
