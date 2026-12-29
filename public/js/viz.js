// Draws the live system view from world state. All values are escaped, and no inline styles are used.
import { servicePort, human } from './sim/util.js';
import { headId, repoStatus } from './sim/git.js';
import { endpoints, tryService } from './sim/k8s.js';
import { quote } from './sim/shell.js';
import { play, calm } from './sound.js';
import { firing, query } from './sim/prom.js';
import { plan } from './sim/terraform.js';
import { isPublicSubnet, isPublic, s3Keys, targets, lbArn, REGION } from './sim/aws.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bar = (pct, cls = '') => `<span class="bar ${cls}"><i data-w="${Math.max(1, Math.min(100, Math.round(pct)))}"></i></span>`;
// A name that puts a useful command in the terminal. The learner still presses Enter.
const ask = (cmd, label) => `<button class="cmd" data-cmd="${esc(cmd)}" title="Type: ${esc(cmd)}">${esc(label)}</button>`;
const key = (k) => `data-k="${esc(k)}"`;
const nsOf = (ns) => (ns && ns !== 'default' ? ` -n ${ns}` : '');
const none = (t) => `<p class="quiet">${t}</p>`;
const state = (ok, t) => `<span class="st ${ok ? 'ok' : 'bad'}">${esc(t)}</span>`;

function linux(w) {
  const used = Math.min(w.used(), w.disk.total);
  const pct = (used / w.disk.total) * 100;
  const sv = Object.values(w.services);
  const files = w.fs.list(w.cwd).filter((n) => n !== '.git');
  return `<div class="cols">
    <section><h4>Current directory</h4><p class="mono">${esc(w.cwd)}</p><ul class="files">${files.slice(0, 14).map((n) => { const p = `${w.cwd === '/' ? '' : w.cwd}/${n}`; const f = w.fs.get(p); return `<li ${key('f' + p)} class="${f.t === 'd' ? 'dir' : ''}"><span>${ask(`${f.t === 'd' ? 'cd' : 'cat'} ${quote([n])}`, n + (f.t === 'd' ? '/' : ''))}</span><b>${(f.m & 0o777).toString(8)} ${esc(f.o)}</b></li>`; }).join('') || '<li>empty</li>'}</ul></section>
    <section><h4>Disk</h4><p>${human(used)}B of ${human(w.disk.total)}B used</p>${bar(pct, pct > 90 ? 'hot' : '')}
    ${sv.length ? `<h4>Services</h4><ul class="rows">${sv.map((s) => `<li ${key('s' + s.name)}><b>${ask(`systemctl status ${s.name}`, s.name)}</b>${state(s.state === 'active', s.state)}<span>${s.state === 'active' && servicePort(w, s) ? `port ${servicePort(w, s)}` : ''}</span><span>${s.enabled ? 'starts at boot' : 'not at boot'}</span></li>`).join('')}</ul>` : ''}</section></div>`;
}

function git(w) {
  const root = Object.keys(w.repos).find((r) => w.cwd === r || w.cwd.startsWith(r + '/')) ?? Object.keys(w.repos)[0];
  if (!root) return none('No repository yet. It appears here after git init.');
  const r = w.repos[root];
  const order = Object.keys(r.objects);
  const tips = [...Object.values(r.heads), ...Object.values(r.tracking), headId(r)].filter(Boolean);
  const live = new Set();
  for (const q = [...tips]; q.length;) { const x = q.pop(); if (!live.has(x)) { live.add(x); q.push(...r.objects[x].parents); } }
  const list = order.filter((id) => live.has(id)).slice(-9);
  const lane = {};
  const lanes = [];
  for (const id of [...list].reverse()) {
    if (lane[id] == null) { lane[id] = lanes.length; lanes.push(id); }
    r.objects[id].parents.forEach((p, k) => { if (list.includes(p) && (lane[p] == null || (k === 0 && lane[id] < lane[p]))) lane[p] = k ? Math.max(...Object.values(lane)) + 1 : lane[id]; });
  }
  const X = (id) => 40 + list.indexOf(id) * 92;
  const Y = (id) => 58 + lane[id] * 46;
  const names = (id) => [...Object.entries(r.heads), ...Object.entries(r.tracking)].filter(([, v]) => v === id).map(([n]) => n);
  const W = Math.max(420, 100 + list.length * 92);
  const Hh = 92 + Math.max(0, ...list.map((i) => lane[i])) * 46;
  const s = repoStatus(w, root, r);
  const box = (t, a) => `<li><b>${t}</b><span>${a.length ? a.map(esc).join(', ') : 'nothing'}</span></li>`;
  return `<div class="scroll"><svg class="graph" viewBox="0 0 ${W} ${Hh}" width="${W}" height="${Hh}" role="img" aria-label="Commit graph">
    ${list.flatMap((id) => r.objects[id].parents.filter((p) => list.includes(p)).map((p) => `<path d="M${X(p)} ${Y(p)} C${X(p) + 46} ${Y(p)} ${X(id) - 46} ${Y(id)} ${X(id)} ${Y(id)}"/>`)).join('')}
    ${list.map((id) => `<g class="commit" ${key('c' + id)} data-cmd="git show ${id.slice(0, 7)}" tabindex="0" role="button" aria-label="Commit ${id.slice(0, 7)}: ${esc(r.objects[id].msg)}"><title>${esc(r.objects[id].msg)}</title><circle class="${id === headId(r) ? 'head' : ''}" cx="${X(id)}" cy="${Y(id)}" r="9"/><text x="${X(id)}" y="${Y(id) + 26}">${id.slice(0, 7)}</text>${names(id).map((n, i) => `<text class="ref ${n === r.HEAD.ref ? 'on' : ''}" x="${X(id)}" y="${Y(id) - 16 - i * 14}">${esc(n)}</text>`).join('')}</g>`).join('')}
  </svg></div>
  <ul class="rows wide">${r.state ? `<li><b>In progress</b>${state(false, r.state.kind === 'pick' ? 'conflict' : r.state.kind)}</li>` : ''}${s.unmerged.length ? box('Conflicts', s.unmerged) : ''}${box('Working directory', [...s.modified.map(([p]) => p), ...s.untracked.map((p) => p + ' (new)')])}${box('Staged', s.staged.map(([p]) => p))}</ul>`;
}

function docker(w) {
  const d = w.docker;
  const nets = Object.keys(d.networks).filter((n) => d.containers.some((c) => c.nets.includes(n)));
  const max = Math.max(1, ...d.images.map((i) => i.size));
  const card = (c) => `<li ${key('d' + c.name)} class="box ${c.status === 'running' ? '' : 'down'}"><b>${ask(`docker logs ${c.name}`, c.name)}</b><span>${esc(c.image)}</span>${state(c.status === 'running', c.status === 'running' ? 'running' : `exited (${c.code ?? 0})`)}${c.ports.length ? `<span>${c.ports.map((p) => `localhost:${p.h} to ${p.c}`).join(', ')}</span>` : ''}${c.mounts.map((m) => `<span>${m.type} ${esc(m.type === 'volume' ? m.src : m.src.split('/').pop())} at ${esc(m.dst)}</span>`).join('')}</li>`;
  return `<div class="cols"><section><h4>Containers</h4>${nets.map((n) => `<div class="net"><h5>network ${esc(n)}</h5><ul class="boxes">${d.containers.filter((c) => c.nets.includes(n)).map(card).join('')}</ul></div>`).join('') || none('No containers yet.')}</section>
  <section><h4>Images</h4>${d.images.length ? `<ul class="sizes">${d.images.map((i) => `<li ${key('i' + i.ref)}><span>${ask(`docker history ${i.ref.startsWith('<') ? i.id.slice(0, 12) : i.ref}`, i.ref)}</span><b>${human(i.size)}B</b>${bar((i.size / max) * 100)}</li>`).join('')}</ul>` : none('No images yet.')}${Object.keys(d.volumes).length ? `<h4>Volumes</h4><p>${Object.keys(d.volumes).map(esc).join(', ')}</p>` : ''}</section></div>`;
}

function kubernetes(w) {
  const k = w.k8s;
  if (!k) return none('This lab has no cluster.');
  const pod = (p) => `<li ${key('p' + p.name)} data-pod="${esc(p.name)}" class="box ${p.ready ? '' : 'down'}"><b>${ask(`kubectl describe pod ${p.name}${nsOf(p.ns)}`, p.name)}</b><span>${esc(p.spec.containers[0].image)}</span>${state(p.ready, p.ready ? 'Ready' : p.status === 'Running' ? 'Running, not ready' : p.status)}${p.restarts ? `<span>${p.restarts} restarts</span>` : ''}</li>`;
  const lost = k.pods.filter((p) => !p.node);
  const svcs = Object.values(k.objs).filter((o) => o.kind === 'Service');
  return `<div class="nodes">${k.nodes.map((n) => `<section class="net"><h5>${esc(n.name)}${n.cordoned ? ' (scheduling disabled)' : ''}</h5><ul class="boxes">${k.pods.filter((p) => p.node === n.name).map(pod).join('') || '<li class="quiet">no Pods</li>'}</ul></section>`).join('')}</div>
  ${lost.length ? `<section class="net warn"><h5>Waiting for a node</h5><ul class="boxes">${lost.map(pod).join('')}</ul></section>` : ''}
  ${svcs.length ? `<h4>Services</h4><ul class="rows">${svcs.map((s) => { const n = endpoints(w, s).length; return `<li ${key('v' + s.metadata.name)}><b>${ask(`kubectl describe svc ${s.metadata.name}${nsOf(s.metadata.namespace)}`, s.metadata.name)}</b>${state(n > 0, `${n} endpoint${n === 1 ? '' : 's'}`)}<span>port ${s.spec.ports[0].port} to ${esc(s.spec.ports[0].targetPort ?? s.spec.ports[0].port)}</span><span>selects ${esc(Object.entries(s.spec.selector ?? {}).map((x) => x.join('=')).join(', '))}</span><button class="send" data-traffic="${esc(s.metadata.namespace)}/${esc(s.metadata.name)}" data-testid="view-send-traffic-button">Send 8 requests</button><span class="answer" role="status"></span></li>`; }).join('')}</ul>` : ''}`;
}

function cicd(w) {
  const r = w.ci.runs[0];
  const past = w.ci.runs.length > 1 ? `<p class="past">Earlier runs: ${w.ci.runs.slice(1, 13).map((x) => state(x.status === 'success', x.status)).join(' ')}</p>` : '';
  if (!r) return none('No pipeline runs yet. Push a commit that contains a workflow.');
  return `<p><b>${esc(r.name)}</b> on ${esc(r.branch)}, commit <span class="mono">${esc(r.sha.slice(0, 7))}</span> ${state(r.status === 'success', r.status)}</p>${r.error ? `<p class="err">${esc(r.error)}</p>` : ''}
  <ol class="jobs">${r.jobs.map((j) => `<li ${key('j' + r.id + j.name)} class="box ${j.status === 'failure' ? 'down' : j.status === 'skipped' ? 'skip' : ''}"><b>${ask(`gh run view ${r.id} ${j.status === 'failure' ? '--log-failed' : '--log'}`, j.name)}</b>${state(j.status === 'success', j.status)}${j.needs.length ? `<span>after ${j.needs.map(esc).join(', ')}</span>` : ''}<ul>${j.steps.map((s) => `<li class="${s.status}">${esc(s.name)}</li>`).join('')}</ul></li>`).join('')}</ol>${past}${w.k8s ? kubernetes(w) : ''}`;
}

function aws(w) {
  const of = (type) => Object.entries(w.cloud).filter(([, x]) => x.type === type);
  const name = (x) => x.attrs.tags?.Name ?? x.attrs.name;
  const inst = ([id, x]) => { const s = x.state ?? 'running'; return `<li ${key(id)} class="box ${s === 'running' ? '' : 'down'}"><b>${ask(`aws ec2 describe-instances --instance-ids ${id}`, name(x) ?? id)}</b><span>${esc(name(x) ? `${id}, ` : '')}${esc(x.attrs.instance_type)}</span>${state(s === 'running', s)}${x.pub && s === 'running' ? `<span>${esc(x.pub)}</span>` : ''}</li>`; };
  const db = ([id, x]) => `<li ${key(id)} class="box"><b>${ask('aws rds describe-db-instances', id)}</b><span>${esc(x.attrs.engine)}</span></li>`;
  const boxes = (l) => `<ul class="boxes">${l.join('') || '<li class="quiet">empty</li>'}</ul>`;
  const vpcs = of('aws_vpc').map(([v, x]) => {
    const gate = of('aws_internet_gateway').find(([, g]) => g.attrs.vpc_id === v);
    const subs = of('aws_subnet').filter(([, s]) => s.attrs.vpc_id === v);
    return `<section class="net" ${key(v)}><h5>${ask('aws ec2 describe-vpcs', `network ${name(x) ?? v}`)}, ${esc(x.attrs.cidr_block)}. ${gate ? 'Internet gateway attached' : 'No internet gateway'}</h5><div class="nodes">${subs.map(([s, y]) => { const pub = isPublicSubnet(w, s); return `<div class="net"><h5>${ask('aws ec2 describe-route-tables', name(y) ?? s)} in ${esc(y.attrs.availability_zone ?? REGION)}: ${pub ? 'has a route to the internet' : 'no route to the internet'}</h5>${boxes([...of('aws_instance').filter(([, i]) => i.attrs.subnet_id === s).map(inst), ...of('aws_db_instance').filter(([, d]) => d.subnet === s).map(db)])}</div>`; }).join('') || none('No subnets yet.')}</div></section>`;
  }).join('');
  const loose = [...of('aws_instance').filter(([, i]) => !w.cloud[i.attrs.subnet_id]).map(inst), ...of('aws_db_instance').filter(([, d]) => !d.subnet).map(db)];
  const rows = (title, l) => (l.length ? `<h4>${title}</h4><ul class="rows">${l.join('')}</ul>` : '');
  const rights = (x) => [...(x.managed ?? []).map((m) => m.split('/').pop()), ...Object.keys(x.inline ?? {})].join(', ') || 'no policies, so nothing is allowed';
  const out = `${rows('Load balancer', of('aws_lb').map(([id, x]) => { const t = targets(w, x.target); const ok = t.filter((y) => y.state !== 'unhealthy').length; return `<li ${key(id)}><b>${ask(`aws elbv2 describe-target-health --target-group-arn ${lbArn('targetgroup', w.cloud[x.target].attrs.name)}`, x.attrs.name)}</b>${state(ok > 0 && ok === t.length, `${ok} of ${t.length} targets in service`)}</li>`; }))}
  ${rows('Auto Scaling', of('aws_autoscaling_group').map(([id, x]) => `<li ${key(id)}><b>${ask('aws autoscaling describe-auto-scaling-groups', x.attrs.name)}</b><span>wants ${x.attrs.desired}, from ${x.attrs.min} to ${x.attrs.max}</span></li>`))}
  ${vpcs}${loose.length ? boxes(loose) : ''}
  ${rows('Security groups', of('aws_security_group').map(([id, x]) => `<li ${key(id)}><b>${ask(`aws ec2 describe-security-groups --group-ids ${id}`, x.attrs.name)}</b><span>${(x.attrs.ingress ?? []).map((r) => esc(`port ${r.protocol === '-1' ? 'any' : r.from_port} from ${[...(r.cidr_blocks ?? []), ...(r.security_groups ?? []).map((g) => w.cloud[g]?.attrs.name ?? g)].map((c) => (c === '0.0.0.0/0' ? 'everyone' : c)).join(', ')}`)).join('; ') || 'nothing may come in'}</span></li>`))}
  ${rows('Buckets', of('aws_s3_bucket').map(([id, x]) => { const k = s3Keys(x); const open = k.filter((o) => isPublic(w, id, o)).length; return `<li ${key(id)}><b>${ask(`aws s3 ls s3://${id}`, id)}</b><span>${k.length} file${k.length === 1 ? '' : 's'}</span>${state(!open, open ? `${open} public` : 'private')}</li>`; }))}
  ${rows('Functions', of('aws_lambda_function').map(([id, x]) => `<li ${key(id)}><b>${ask(`aws lambda get-function-configuration --function-name ${x.attrs.function_name}`, x.attrs.function_name)}</b>${x.last ? state(x.last === 'ok', x.last === 'ok' ? 'last run worked' : 'last run failed') : '<span>not called yet</span>'}<span>limit ${x.attrs.timeout} s</span></li>`))}
  ${rows('Users and roles', [...of('aws_iam_user'), ...of('aws_iam_role')].map(([id, x]) => `<li ${key(id)}><b>${ask(`aws iam list-attached-${x.type.slice(8)}-policies --${x.type.slice(8)}-name ${x.attrs.name}`, x.attrs.name)}</b><span>${esc(rights(x))}</span></li>`))}`;
  return /<li|<section/.test(out) ? out : none('The account is empty. Things you create appear here.');
}

function terraform(w) {
  const dir = Object.keys(w.tf).find((d) => w.cwd.startsWith(d)) ?? Object.keys(w.tf)[0];
  const T = w.tf[dir] ?? { state: [] };
  let actions = null;
  if (T.init) try { actions = plan(w, dir).actions; } catch { /* the code does not parse right now */ }
  const li = (a) => a.map((x) => `<li ${key((x.cmd ?? '') + x.a)} class="box ${x.bad ? 'down' : ''}"><b>${x.cmd ? ask(x.cmd, x.a) : esc(x.a)}</b><span>${esc(x.b)}</span></li>`).join('') || '<li class="quiet">empty</li>';
  const managed = new Set(T.state.map((x) => x.id));
  return `${T.lock ? `<p class="err">State is locked by ${esc(T.lock.who)}</p>` : ''}<div class="cols three">
  <section><h4>Code wants</h4><ul class="stack">${actions == null ? `<li class="quiet">${T.init ? 'The configuration has an error' : 'Not initialized'}</li>` : actions.length ? li(actions.map((a) => ({ a: a.addr, cmd: 'terraform plan', b: { create: 'to create', update: 'to change', replace: 'to replace', delete: 'to destroy', move: 'to move' }[a.act], bad: ['replace', 'delete'].includes(a.act) }))) : '<li class="quiet">No changes</li>'}</ul></section>
  <section><h4>State records</h4><ul class="stack">${li(T.state.map((x) => ({ a: x.addr, cmd: `terraform state show ${quote([x.addr])}`, b: x.id })))}</ul></section>
  <section><h4>Cloud contains</h4><ul class="stack">${li(Object.entries(w.cloud).map(([id, x]) => ({ a: id, b: `${x.type}${managed.has(id) ? '' : ', unmanaged'}`, bad: !managed.has(id) })))}</ul></section></div>`;
}

function monitoring(w) {
  if (!w.metrics.length) return none('No metrics in this environment.');
  const rps = query(w, 'sum by (service) (rate(http_requests_total[5m]))');
  const err = Object.fromEntries(query(w, 'sum by (service) (rate(http_requests_total{status="500"}[5m])) / sum by (service) (rate(http_requests_total[5m]))').map((s) => [s.labels.service, s.v * 100]));
  const max = Math.max(...rps.map((s) => s.v));
  const al = firing(w);
  return `<div class="cols"><section><h4>Requests per second</h4><ul class="sizes">${rps.map((s) => `<li><span>${esc(s.labels.service)}</span><b>${s.v.toFixed(0)}</b>${bar((s.v / max) * 100)}</li>`).join('')}</ul></section>
  <section><h4>Alerts firing</h4>${al.length ? `<ul class="rows">${al.map((a) => `<li ${key('a' + a.name)}><b>${ask('amtool alert', a.name)}</b>${state(false, a.labels.service ?? 'firing')}<span>${esc(a.summary)}</span></li>`).join('')}</ul>` : none(w.alerts.rules.length ? 'None.' : 'No rules are loaded.')}
  ${w.k8s ? '' : `<p class="quiet">Rules loaded: ${w.alerts.rules.length}. Highest error share: ${Math.max(...Object.values(err)).toFixed(0)}%.</p>`}</section></div>${w.k8s ? kubernetes(w) : ''}`;
}

const VIEWS = { linux: ['Server', linux], git: ['Git', git], docker: ['Docker', docker], kubernetes: ['Kubernetes', kubernetes], cicd: ['Pipeline', cicd], aws: ['AWS', aws], terraform: ['Terraform', terraform], monitoring: ['Monitoring', monitoring] };
const TOPIC = { Linux: 'linux', Git: 'git', Docker: 'docker', Kubernetes: 'kubernetes', 'CI/CD': 'cicd', AWS: 'aws', Terraform: 'terraform', Monitoring: 'monitoring' };

export function viewsFor(lab) {
  if (lab.track === 'sandbox') return Object.keys(VIEWS);
  const main = TOPIC[lab.topic] ?? lab.track;
  return [...new Set([main, ...(main === 'cicd' ? ['git'] : []), 'linux'])];
}
export const viewName = (id) => VIEWS[id][0];
const drawn = new WeakMap();

// Redraws a view. Items that are new or different since the last drawing of the same view are animated.
export function drawView(id, w, el) {
  const old = drawn.get(el)?.id === id ? drawn.get(el) : null;
  try { el.innerHTML = VIEWS[id][1](w); } catch (e) { console.error(e); el.innerHTML = none('This view could not be drawn. The terminal still works.'); }
  const items = new Map();
  el.querySelectorAll('[data-k]').forEach((x) => {
    const sig = x.className + x.textContent;
    items.set(x.dataset.k, sig);
    if (old && !old.items.has(x.dataset.k)) x.classList.add('fresh');
    else if (old && old.items.get(x.dataset.k) !== sig) x.classList.add('changed');
  });
  const bars = [...el.querySelectorAll('[data-w]')];
  bars.forEach((x, i) => { x.style.width = `${old?.bars[i] ?? 0}%`; });
  if (bars.length) el.getBoundingClientRect();
  bars.forEach((x) => { x.style.width = `${x.dataset.w}%`; });
  drawn.set(el, { id, items, bars: bars.map((x) => x.dataset.w) });
}

// Sends requests from a Service to the Pods that would really receive them in this world.
export async function sendTraffic(button, w, el) {
  const [ns, name] = button.dataset.traffic.split('/');
  const s = Object.values(w.k8s.objs).find((o) => o.kind === 'Service' && o.metadata.name === name && o.metadata.namespace === ns);
  if (!s) return;
  const res = tryService(w, s);
  const answer = button.parentElement.querySelector('.answer');
  button.disabled = true;
  const here = (x) => { const a = x.getBoundingClientRect(); const b = el.getBoundingClientRect(); return [a.left + a.width / 2 - b.left + el.scrollLeft, a.top + a.height / 2 - b.top + el.scrollTop]; };
  const [x, y] = here(button);
  const boxes = [...el.querySelectorAll('[data-pod]')];
  let ok = 0;
  let sent = 0;
  const say = (r) => { sent++; if (r.ok) ok++; answer.textContent = `${ok} of ${sent} answered`; };
  const one = async (r, i) => {
    if (calm()) { say(r); return; }
    const pod = boxes.find((b) => b.dataset.pod === r.pod);
    const [tx, ty] = pod ? here(pod) : [x + 130, y - 12];
    const dot = document.createElement('i');
    dot.className = 'dot';
    el.append(dot);
    const at = (px, py, o = 1) => ({ transform: `translate(${px - 6}px, ${py - 6}px)`, opacity: o });
    await dot.animate([at(x, y), at(tx, ty)], { duration: 620, delay: i * 130, easing: 'ease-in-out', fill: 'both' }).finished;
    if (r.ok) { play('packet'); pod?.animate([{ transform: 'scale(1.06)' }, { transform: 'none' }], 220); } else { play('drop'); dot.classList.add('lost'); await dot.animate([at(tx, ty), at(tx + 14, ty + 46, 0)], { duration: 380, easing: 'ease-in' }).finished; }
    dot.remove();
    say(r);
  };
  await Promise.all(res.map(one));
  const why = res.find((r) => !r.ok)?.why;
  answer.textContent = `${ok} of ${res.length} answered${why ? `: ${why}` : `, by ${new Set(res.map((r) => r.pod)).size} Pods`}`;
  answer.classList.toggle('bad', ok < res.length);
  button.disabled = false;
}
