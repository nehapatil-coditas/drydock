// End-to-end check of Real Mode: real containers through the real server. Needs Docker and the drydock-real:1 image.
// Each workshop must fail its check first, then pass after a real solution is typed into the terminal.
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp } from '../server/index.js';

const PORT = 46233;
const base = `localhost:${PORT}`;
const app = createApp({ port: PORT, log: () => {} });
await new Promise((r) => { app.server.listen(PORT, '127.0.0.1', r); });
const Cookie = (await fetch(`http://${base}/`)).headers.getSetCookie()[0].split(';')[0];
const status = await (await fetch(`http://${base}/api/real/status`, { headers: { Cookie } })).json();
if (!status.engine || !status.image) { console.error('Real Mode is not available:', status); await app.close(); process.exit(1); }

function session(workshop) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`ws://${base}/api/real?workshop=${workshop}`, { headers: { Cookie, Origin: `http://${base}` } });
    const s = { out: '', n: 0, close: () => ws.close() };
    let onCheck = null;
    const send = (m) => ws.send(JSON.stringify(m));
    s.until = async (re, ms = 20000) => { const end = Date.now() + ms; while (!re.test(s.out)) { if (Date.now() > end) throw new Error(`${workshop}: timed out waiting for ${re}\n${s.out.slice(-800)}`); await new Promise((r) => { setTimeout(r, 40); }); } return re.exec(s.out); };
    // Types a command and waits for a marker that only the finished command can print.
    s.run = async (cmd) => { const id = ++s.n; const from = s.out.length; send({ t: 'i', d: `${cmd}\necho "end"-${id}-\n` }); await s.until(new RegExp(`end-${id}-`)); return s.out.slice(from); };
    s.check = () => new Promise((r) => { onCheck = r; send({ t: 'check' }); });
    ws.on('message', (d, bin) => {
      if (bin) { s.out += d.toString('utf8'); return; }
      const m = JSON.parse(d);
      if (m.t === 'ready') { send({ t: 'r', c: 200, r: 40 }); s.until(/real.*\$ /).then(() => resolve(s), reject); }
      if (m.t === 'check') onCheck?.(m);
    });
    ws.on('error', reject);
  });
}

const workshops = {
  async isolation() {
    const s = await session('shell');
    const o = await s.run('id -u; cat /proc/self/status | grep -E "CapEff|NoNewPrivs"; ls /sys/class/net; touch /etc/x; cat /sys/fs/cgroup/pids.max /sys/fs/cgroup/memory.max; ls /var/run/docker.sock');
    assert.match(o, /10001/, 'runs as an ordinary user');
    assert.match(o, /CapEff:\s+0000000000000000/, 'has no capabilities');
    assert.match(o, /NoNewPrivs:\s+1/);
    assert.match(o, /Read-only file system/, 'root filesystem is read-only');
    assert.match(o, /128\s+268435456/, 'process and memory limits are set');
    assert.doesNotMatch(o, /eth0/, 'has no network');
    assert.match(o, /docker\.sock.*No such file/, 'cannot reach the engine');
    s.close();
  },
  async 'bash-backup'() {
    const s = await session('bash-backup');
    assert.equal((await s.check()).ok, false);
    await s.run(`printf '%s\\n' '#!/bin/bash' 'set -euo pipefail' '[ -d "$1" ] || exit 1' 'cp -r "$1"/. "$2"/' > backup.sh`);
    const r = await s.check();
    assert.ok(r.ok, r.text);
    s.close();
  },
  async 'git-bisect'() {
    const s = await session('git-bisect');
    assert.equal((await s.check()).ok, false);
    await s.run('cd calc && git bisect start HEAD v1.0 && git bisect run bash test.sh; git rev-parse refs/bisect/bad > ~/answer.txt');
    const r = await s.check();
    assert.ok(r.ok, r.text);
    s.close();
  },
  async 'json-logs'() {
    const s = await session('json-logs');
    assert.equal((await s.check()).ok, false);
    await s.run(`jq -r 'select(.ms > 1000) | .route' app.jsonl | sort | uniq -c | sort -rn | awk 'NR==1 {print $2}' > slow.txt; jq -s 'map(select(.status == 500)) | length' app.jsonl > errors.txt`);
    const r = await s.check();
    assert.ok(r.ok, r.text);
    s.close();
  },
  async runaway() {
    const s = await session('runaway');
    await s.run('sleep 1; pkill -f report-job');
    assert.equal((await s.check()).ok, false, 'killing only the job is not enough');
    await s.run('pkill -f report-supervisor; pkill -f report-job');
    const r = await s.check();
    assert.ok(r.ok, r.text);
    s.close();
  },
};

let bad = 0;
const queue = Object.entries(workshops);
// Two at a time, because that is the server's session limit.
await Promise.all([0, 1].map(async () => {
  while (queue.length) {
    const [name, fn] = queue.shift();
    try { await fn(); console.log(`ok   ${name}`); } catch (e) { bad++; console.log(`FAIL ${name}\n${e.stack}`); }
    for (let i = 0; i < 100 && app.sessions.size > queue.length + 1; i++) await new Promise((r) => { setTimeout(r, 50); });
  }
}));
await app.close();
process.exit(bad ? 1 : 0);
