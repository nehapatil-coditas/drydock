// The home illustration doubles as the map: every lab is a container on the ship, and the dock floods as you finish them.
// The crane follows the pointer and the keyboard, and lowers newly finished labs on board.
import { esc } from './viz.js';
import { play, calm } from './sound.js';

const W = 1200;
const H = 560;
const CW = 54;
const CH = 30;
const DECK = 350;
const REST = { x: 1050, y: 112 };
const QUAY = { x: 26, y: 362 };
const level = (share) => 512 - share * 92;
const lift = (share) => Math.max(0, share - 0.4) * 34;

export function drawShip(groups, isDone, loading = []) {
  const all = groups.flatMap((g) => g.labs);
  const done = all.filter((l) => isDone(l.id)).length;
  const before = (done - loading.length) / all.length;
  let x = 172;
  const boxes = groups.map((g) => {
    const cols = Math.ceil(g.labs.length / 7);
    const at = x;
    x += cols * (CW + 3) + 12;
    const rows = Math.ceil(g.labs.length / cols);
    const top = DECK - rows * (CH + 2) - 10;
    return `<g class="cargo t-${g.id}">${g.labs.map((l, i) => {
      const bx = at + (i % cols) * (CW + 3);
      const by = DECK - (Math.floor(i / cols) + 1) * (CH + 2);
      const ribs = Array.from({ length: 6 }, (_, k) => `M${bx + 7 + k * 8} ${by + 5}v${CH - 10}`).join('');
      const fin = isDone(l.id);
      return `<a href="#/lab/${l.id}" class="${fin ? 'done' : ''}" data-id="${l.id}" data-x="${bx}" data-y="${by}" data-top="${top}" data-info="${esc(`${g.name}: ${l.title}. ${l.level}, ${l.minutes} min${fin ? ', done' : ''}`)}" aria-label="${esc(l.title)}${fin ? ', done' : ''}"><rect x="${bx}" y="${by}" width="${CW}" height="${CH}"/><path d="${ribs}"/></a>`;
    }).join('')}<text x="${at + (cols * (CW + 3) - 3) / 2}" y="${top}">${esc(g.name)}</text></g>`;
  }).join('');
  return `<svg class="ship" viewBox="0 0 ${W} ${H}" role="group" aria-label="A container ship in dry dock. Each container is a lab. ${done} of ${all.length} are done." data-before="${before}" data-after="${done / all.length}">
    <defs><clipPath id="dock"><path d="M96 380h1008v146H96z"/></clipPath></defs>
    <path class="crane" d="M4 470V70h16v400zM1110 470V70h18v400zM4 70h1140v14H4zM20 150l66-66H70l-50 46zM1110 150l-72-66h18l54 48z"/>
    <path class="wall" d="M0 392h96v36h34v36h34v36h34v60H0zM${W} 392h-96v36h-34v36h-34v36h-34v60h198z"/>
    <path class="floor" d="M0 526h${W}v34H0z"/>
    <path class="block" d="M300 494h44v32h-44zM460 494h44v32h-44zM620 494h44v32h-44zM780 494h44v32h-44z"/>
    <g class="vessel"><g class="bob">
      <path class="hull" d="M146 350h886c-10 62-46 112-96 144H262c-62-24-98-78-116-144z"/>
      <path class="keel" d="M184 430h826c-18 28-42 48-74 64H262c-36-14-60-36-78-64z"/>
      <path class="stripe" d="M146 350h886l-3 14H150z"/>
      <path class="bridge" d="M912 350V216h84v134z"/><path class="bridge top" d="M900 200h112v18H900z"/>
      <path class="glass" d="M922 230h64v18h-64zM922 262h14v14h-14zM946 262h14v14h-14zM970 262h14v14h-14z"/>
      <path class="funnel" d="M934 200v-42h36v42z"/><path class="stripe" d="M934 168h36v10h-36z"/>
      <text class="name" x="250" y="410">DEVOPS BY DOING</text>
      ${boxes}
    </g></g>
    <g clip-path="url(#dock)"><g class="sea"><path class="water" d="M-80 0q40 -8 80 0${'t80 0'.repeat(20)}V200H-80z"/></g></g>
    <g class="trolley"><path class="cable"/><path class="cab" d="M-26 66h52v20h-52z"/><path class="hook" d="M-31 0h62v7h-62z"/></g>
  </svg>`;
}

// Brings the drawing to life. Returns a function that stops it.
export function runShip(svg, info, loading) {
  const still = calm();
  const q = (s) => svg.querySelector(s);
  const trolley = q('.trolley');
  const cable = q('.cable');
  const hook = q('.hook');
  const before = Number(svg.dataset.before);
  const after = Number(svg.dataset.after);
  const pos = { ...REST };
  const text = info.innerHTML;
  let up = 0;
  let raf = 0;
  let live = true;
  let busy = false;

  const place = () => {
    trolley.setAttribute('transform', `translate(${pos.x} 0)`);
    cable.setAttribute('d', `M-18 84L-24 ${pos.y}M18 84L24 ${pos.y}`);
    hook.setAttribute('transform', `translate(0 ${pos.y})`);
  };
  const flood = (share) => {
    up = lift(share);
    q('.sea').style.transform = `translateY(${level(share)}px)`;
    q('.vessel').style.transform = `translateY(${-up}px)`;
    svg.classList.toggle('afloat', up > 0);
  };
  const move = (x, y, ms, each) => new Promise((ok) => {
    cancelAnimationFrame(raf);
    const from = { ...pos };
    const t0 = performance.now();
    const tick = (t) => {
      if (!live) return;
      const k = still ? 1 : Math.min(1, Math.max(0, (t - t0) / ms));
      const e = k < 0.5 ? 2 * k * k : 1 - (2 - 2 * k) ** 2 / 2;
      pos.x = from.x + (x - from.x) * e;
      pos.y = from.y + (y - from.y) * e;
      place();
      each?.();
      if (k < 1) raf = requestAnimationFrame(tick); else ok();
    };
    raf = requestAnimationFrame(tick);
  });

  async function load(a) {
    const x = Number(a.dataset.x);
    const y = Number(a.dataset.y);
    const carry = () => a.setAttribute('transform', `translate(${pos.x - CW / 2 - x} ${pos.y + 7 + up - y})`);
    await move(QUAY.x + CW / 2, QUAY.y - 7, 700);
    play('crane');
    await move(pos.x, 112, 450, carry);
    await move(x + CW / 2, 112, 800, carry);
    await move(pos.x, y - up - 7, 600, carry);
    a.removeAttribute('transform');
    play('clank');
  }

  place();
  flood(before);
  const arriving = still ? [] : loading.map((id) => q(`[data-id="${id}"]`)).filter(Boolean).slice(-3);
  (async () => {
    if (arriving.length) {
      busy = true;
      svg.classList.add('loading');
      arriving.forEach((a, i) => a.setAttribute('transform', `translate(${QUAY.x - Number(a.dataset.x)} ${QUAY.y - i * (CH + 1) + up - Number(a.dataset.y)})`));
      for (const a of [...arriving].reverse()) await load(a);
      svg.classList.remove('loading');
      busy = false;
    }
    if (!live) return;
    if (after > before) { svg.getBoundingClientRect(); play('splash'); }
    flood(after);
    if (arriving.length) move(REST.x, REST.y, 700);
  })();

  const over = (e) => {
    const a = e.target.closest?.('.cargo a');
    if (!a) return;
    info.textContent = a.dataset.info;
    if (!busy) move(Number(a.dataset.x) + CW / 2, Number(a.dataset.top) - up - 26, 420);
  };
  const out = () => { info.innerHTML = text; if (!busy) move(REST.x, REST.y, 700); };
  svg.addEventListener('pointerover', over);
  svg.addEventListener('focusin', over);
  svg.addEventListener('pointerleave', out);
  svg.addEventListener('focusout', out);
  svg.addEventListener('click', (e) => { if (e.target.closest('.cargo a')) play('clank'); });
  return () => { live = false; cancelAnimationFrame(raf); };
}
