// Real Mode client: xterm.js connected to an isolated container through the local server.
import { Terminal } from '../vendor/xterm.mjs';
import { FitAddon } from '../vendor/addon-fit.mjs';
import { play } from './sound.js';

const WORK = {
  shell: ['Free shell', 'A clean Linux box with Bash, Git, jq, Python and ShellCheck. No goals.', []],
  'bash-backup': ['Write a backup script you can trust', 'Write backup.sh in your home directory. It takes a source and a destination directory and copies every file.', ['Handle file names with spaces, such as those in ~/data.', 'Exit with an error if the source does not exist.', 'Pass shellcheck without warnings.']],
  'git-bisect': ['Find the commit that broke it', 'In ~/calc, addition worked at tag v1.0 and is broken now. 60 commits, one culprit. test.sh passes when the result is right.', ['Let git bisect run do the searching.', 'Write the full ID of the faulty commit to ~/answer.txt.']],
  'json-logs': ['Question 4,000 log lines with jq', 'app.jsonl holds one JSON object per request, with route, status and ms.', ['Write the route with the most requests over 1000 ms to ~/slow.txt.', 'Write the number of requests with status 500 to ~/errors.txt.']],
  runaway: ['Stop a process that keeps coming back', 'Something is burning a full CPU core. Stop it for good.', ['payments-worker must keep running the whole time.', 'If the process returns after you kill it, find out who starts it.']],
};
const $ = (s) => document.querySelector(s);
const status = $('#status');
const list = $('#list');
let ws = null;
let term = null;

for (const [id, [title, text]] of Object.entries(WORK)) {
  const li = document.createElement('li');
  const b = document.createElement('button');
  b.dataset.testid = `real-start-${id}`;
  const t = document.createElement('b');
  t.textContent = title;
  const p = document.createElement('span');
  p.textContent = text;
  b.append(t, p);
  b.disabled = true;
  b.onclick = () => open(id);
  li.append(b);
  list.append(li);
}

async function check() {
  let s = null;
  try { const r = await fetch('api/real/status'); if (r.ok) s = await r.json(); if (s?.hosted) s = null; } catch { /* a static host has no API */ }
  const ready = s?.engine && s?.image;
  status.textContent = !s ? 'Real Mode starts containers, so it only works when Drydock runs on your own computer. All the other labs work here. To use Real Mode, get the project, run npm start, and open the address it prints.'
    : !s.engine ? 'Docker is not running. Start Docker Desktop, then check again.'
      : !s.image ? 'One thing is missing: the practice image. In the project folder run: docker build -t drydock-real:1 real-mode'
        : 'Ready. Each session is a new container with no network access. It is deleted when you leave.';
  status.className = ready ? 'ready' : 'missing';
  list.querySelectorAll('button').forEach((b) => { b.disabled = !ready; });
}

async function open(id) {
  // The terminal measures its font once, so the font has to be there first.
  await document.fonts.load('14px "JetBrains Mono"').catch(() => {});
  ws?.close();
  term?.dispose();
  const [title, text, goals] = WORK[id];
  $('#picker').hidden = true;
  $('#session').hidden = false;
  $('#title').textContent = title;
  $('#text').textContent = text;
  $('#goals').replaceChildren(...goals.map((g) => { const li = document.createElement('li'); li.textContent = g; return li; }));
  $('#check').hidden = id === 'shell';
  $('#result').textContent = '';
  term = new Terminal({ fontFamily: '"JetBrains Mono", monospace', fontSize: 14, cursorBlink: !matchMedia('(prefers-reduced-motion: reduce)').matches, theme: { background: '#0f1f24', foreground: '#e6efee', cursor: '#ffc629' }, scrollback: 3000 });
  const fit = new FitAddon();
  term.loadAddon(fit);
  term.open($('#xterm'));
  fit.fit();
  const sock = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/real?workshop=${id}`);
  ws = sock;
  sock.binaryType = 'arraybuffer';
  const send = (m) => { if (sock.readyState === 1) sock.send(JSON.stringify(m)); };
  const size = () => { fit.fit(); send({ t: 'r', c: term.cols, r: term.rows }); };
  const mine = term;
  let ended = false;
  sock.onmessage = (e) => {
    if (typeof e.data !== 'string') { mine.write(new Uint8Array(e.data)); return; }
    const m = JSON.parse(e.data);
    if (m.t === 'ready') { size(); mine.focus(); }
    if (m.t === 'check') { play(m.ok ? 'win' : 'error'); $('#result').textContent = m.text.trim(); $('#result').className = m.ok ? 'pass' : 'fail'; $('#check').disabled = false; }
    if (m.t === 'end') { ended = true; mine.write(`\r\n\x1b[33m${m.reason}\x1b[0m\r\n`); }
  };
  sock.onclose = () => { if (!ended && ws === sock) mine.write('\r\n\x1b[33mDisconnected. At most two sessions can be open at once.\x1b[0m\r\n'); $('#check').disabled = false; };
  mine.onData((d) => { for (let i = 0; i < d.length; i += 4000) send({ t: 'i', d: d.slice(i, i + 4000) }); });
  $('#check').onclick = () => { $('#check').disabled = true; $('#result').className = ''; $('#result').textContent = 'Checking...'; send({ t: 'check' }); };
  onresize = size;
}

$('#leave').onclick = () => { ws?.close(); ws = null; term?.dispose(); term = null; onresize = null; $('#session').hidden = true; $('#picker').hidden = false; check(); };
$('#again').onclick = check;
check();
