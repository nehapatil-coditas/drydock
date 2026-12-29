// The shop on the home page: visitors, a load balancer and three copies of the app. The visitor breaks it.
// The first half is the model. It knows nothing about the page, so the tests can run it without a browser.
import { drawing } from './how/art.js';
import { play, calm } from './sound.js';

export const RATE = { normal: 2, sale: 6 }; // requests in a second
export const CAN = 2.5; // requests one copy can answer in a second
const NOTICE = 2; // seconds until the load balancer sees that a copy is gone
const WAIT = 3; // seconds until Kubernetes starts a new copy
const BOOT = 2; // seconds a copy needs to start

export const openShop = () => ({ t: 0, rate: 'normal', repair: true, due: 0, turn: 0, ok: 0, failed: 0, copies: [0, 1, 2].map(() => ({ state: 'up', at: 0, known: true, room: CAN })) });
export function crash(s, i) { const c = s.copies[i]; if (c.state !== 'up') return false; Object.assign(c, { state: 'down', at: s.t }); return true; }
export function start(s, i) { const c = s.copies[i]; if (c.state !== 'down') return false; Object.assign(c, { state: 'starting', at: s.t, known: false }); return true; }

// Moves the time forward and returns what happened. A request that reaches no copy has `i: null`.
export function tick(s, dt) {
  const out = [];
  s.t += dt;
  s.copies.forEach((c, i) => {
    const age = s.t - c.at;
    c.room = Math.min(CAN, c.room + CAN * dt);
    if (c.state === 'down' && c.known && age >= NOTICE) { c.known = false; out.push({ type: 'noticed', i }); }
    if (c.state === 'down' && s.repair && age >= WAIT) { start(s, i); out.push({ type: 'starting', i }); }
    else if (c.state === 'starting' && age >= BOOT) { Object.assign(c, { state: 'up', at: s.t, known: true, room: CAN }); out.push({ type: 'back', i }); }
  });
  for (s.due += RATE[s.rate] * dt; s.due >= 1; s.due -= 1) {
    let i = null;
    for (let k = 0; k < 3 && i === null; k++) { const n = (s.turn + k) % 3; const c = s.copies[n]; if (c.known && c.room >= 1) i = n; }
    if (i !== null) { s.turn = i + 1; s.copies[i].room -= 1; }
    const ok = i !== null && s.copies[i].state === 'up';
    s[ok ? 'ok' : 'failed'] += 1;
    out.push({ type: 'request', i, ok });
  }
  return out;
}

// ---- the page

const LAST = 24;
const NAME = (i) => `web-${i + 1}`;
const pick = (name, label, all) => `<div role="group" aria-label="${label}"><b>${label}</b>${all.map(([v, t], k) => `<button data-${name}="${v}" aria-pressed="${!k}" data-testid="shop-${name}-${v}">${t}</button>`).join('')}</div>`;

export const drawShop = () => `<section class="wrap shop t-kubernetes" aria-label="Break the shop"><header><h2>Go on, break something</h2><p>This shop runs as three copies of one app. Click a copy to crash it, and see if the visitors notice.</p></header>
  <div class="shop-stage"><svg class="shop-lines" aria-hidden="true"></svg>
    <div class="place" data-spot="users"><i></i><b>Visitors</b></div><div class="place is-ok" data-spot="split"><i></i><b>Load balancer</b></div>
    <div class="shop-copies">${[0, 1, 2].map((i) => `<button class="place" data-copy="${i}" data-testid="shop-copy-${i}"><i></i><span><b>${NAME(i)}</b><em></em></span></button>`).join('')}</div></div>
  <div class="shop-foot"><p class="shop-say" role="status"></p>
    <div class="shop-last"><div class="shop-strip" aria-hidden="true">${'<i></i>'.repeat(LAST)}</div><span data-testid="shop-count"></span></div>
    <div class="shop-set">${pick('rate', 'Visitors', [['normal', 'Normal day'], ['sale', 'Big sale']])}${pick('repair', 'Kubernetes repairs it', [['on', 'Yes'], ['off', 'No']])}<button class="shop-pause" data-testid="shop-pause">Pause</button><a href="#/how/kubernetes">See how Kubernetes does it</a></div></div></section>`;

export function runShop(root) {
  const $ = (q) => root.querySelector(q);
  const stage = $('.shop-stage');
  const spots = { users: $('[data-spot=users]'), split: $('[data-spot=split]') };
  const copies = [...root.querySelectorAll('[data-copy]')];
  const cells = [...$('.shop-strip').children];
  const s = openShop();
  const last = [];
  let paused = false;
  let seen = true;
  let mood = '';

  const say = (t) => { $('.shop-say').textContent = t; };
  const left = () => s.copies.filter((c) => c.state === 'up').length;
  const paint = (el, kind, status) => { el.className = `place is-${status}`; el.querySelector('i').innerHTML = drawing(kind, [status, ''], {}); };
  function show(i) {
    const c = s.copies[i];
    paint(copies[i], 'app', { up: 'ok', down: 'bad', starting: 'work' }[c.state]);
    copies[i].querySelector('em').textContent = { up: 'running', down: 'crashed', starting: 'starting' }[c.state];
    copies[i].setAttribute('aria-label', `${NAME(i)}, ${{ up: 'running. Crash it', down: s.repair ? 'crashed' : 'crashed. Start it again', starting: 'starting' }[c.state]}`);
  }
  function count() {
    cells.forEach((el, k) => { const r = last[last.length - LAST + k]; el.className = r === undefined ? '' : r ? 'is-ok' : 'is-bad'; });
    const bad = last.filter((x) => !x).length;
    $('[data-testid=shop-count]').textContent = last.length ? `Last ${last.length} requests: ${last.length - bad} answered, ${bad} failed` : 'Waiting for visitors';
    const now = last.slice(-5).includes(false) ? 'bad' : 'ok';
    if (now !== mood) { mood = now; paint(spots.users, 'users', mood); }
  }

  const middle = (el) => { const a = el.getBoundingClientRect(); const b = stage.getBoundingClientRect(); return [a.left - b.left + a.width / 2, a.top - b.top + a.height / 2]; };
  function lines() {
    const [x, y] = middle(spots.users.querySelector('i'));
    const [mx, my] = middle(spots.split.querySelector('i'));
    $('.shop-lines').innerHTML = `<path d="M${x} ${y}L${mx} ${my}${copies.map((c) => { const [a, b] = middle(c.querySelector('i')); return `M${mx} ${my}L${a} ${b}`; }).join('')}"/>`;
  }
  function send({ i, ok }) {
    const way = [spots.users, spots.split, ...(i === null ? [] : [copies[i]])].map((el) => middle(el.querySelector('i')));
    const el = document.createElement('i');
    el.className = `shop-req ${ok ? '' : 'is-bad'}`;
    stage.append(el);
    const at = ([x, y], more = {}) => ({ transform: `translate(${x - 8}px, ${y - 8}px)`, ...more });
    const end = way[way.length - 1];
    el.animate([at(way[0], { opacity: 1 }), ...way.slice(1).map((p) => at(p, { opacity: 1 })), at([end[0], end[1] + (ok ? 0 : 26)], { opacity: 0 })], { duration: way.length * 420, easing: 'linear' }).finished.catch(() => {}).then(() => el.remove());
  }

  function tell(e) {
    const crowd = s.rate === 'sale' && left() && left() < 3 ? ' With this many visitors, the copies that are left cannot answer everyone.' : '';
    if (e.type === 'noticed') say(left() ? `The load balancer noticed. It no longer sends anyone to ${NAME(e.i)}.${crowd}` : 'No copy is left, so the shop is down.');
    if (e.type === 'starting') say(`Kubernetes wants 3 copies and counts ${left()}. It starts a new one.`);
    if (e.type === 'back') { say(left() === 3 ? 'All three copies are running again.' : `${NAME(e.i)} is running again.${crowd}`); play('step'); }
    show(e.i);
  }
  const timer = setInterval(() => {
    if (paused || !seen || document.hidden) return;
    let any = false;
    for (const e of tick(s, 0.1)) {
      if (e.type !== 'request') { tell(e); continue; }
      any = true;
      last.push(e.ok);
      if (last.length > LAST) last.shift();
      if (!calm()) send(e);
    }
    if (any) count();
  }, 100);

  root.onclick = (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.copy) {
      const i = Number(b.dataset.copy);
      if (crash(s, i)) { play('drop'); say(`${NAME(i)} crashed. The load balancer does not know it yet, so some visitors get an error.`); }
      else if (!s.repair && start(s, i)) { play('run'); say(`You start ${NAME(i)} yourself.`); }
      show(i);
    } else if (b.matches('.shop-pause')) { paused = !paused; b.textContent = paused ? 'Continue' : 'Pause'; play('click'); return; } else {
      const { rate, repair } = b.dataset;
      if (rate) { s.rate = rate; say(rate === 'sale' ? 'The sale starts: three times as many visitors. All three copies are needed now.' : 'A normal day. One copy could answer everyone.'); }
      if (repair) { s.repair = repair === 'on'; say(s.repair ? 'Kubernetes watches the shop and replaces what crashes.' : 'Nobody watches the shop now. A crashed copy stays down until you click it again.'); copies.forEach((_, i) => show(i)); }
      b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      play('click');
    }
    if (paused) { paused = false; $('.shop-pause').textContent = 'Pause'; }
  };

  paint(spots.split, 'split', 'ok');
  copies.forEach((_, i) => show(i));
  count();
  say('Everything works. Click web-1, web-2 or web-3.');
  const size = new ResizeObserver(lines);
  size.observe(stage);
  // Off the screen the shop stands still.
  const view = new IntersectionObserver((a) => { seen = a[a.length - 1].isIntersecting; });
  view.observe(stage);
  return () => { clearInterval(timer); size.disconnect(); view.disconnect(); };
}
