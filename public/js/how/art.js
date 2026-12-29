// Drawings for the simulations. Each one shows the state of its place, so the picture tells the story without the text.
// A drawing gets the status ('', work, ok, bad, off), the text of the place, and the state of all places.
// Colours are classes: i ink, w paper, g grey, y yellow, s status, c topic, r red. Lines: l ink, ls status, lw white.
import { esc } from '../viz.js';

const R = (x, y, w, h, c, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" class="${c}"/>`;
const C = (x, y, r, c) => `<circle cx="${x}" cy="${y}" r="${r}" class="${c}"/>`;
const P = (d, c) => `<path d="${d}" class="${c}"/>`;
const T = (x, y, s, c = '') => `<text x="${x}" y="${y}" class="${c}">${esc(s)}</text>`;
const cross = (x, y, r = 8) => P(`M${x - r} ${y - r}l${2 * r} ${2 * r}M${x + r} ${y - r}l${-2 * r} ${2 * r}`, 'ls fat');
const tick = (x, y, k = 1) => P(`M${x - 7 * k} ${y}l${5 * k} ${6 * k}l${10 * k} ${-12 * k}`, 'ls fat');
const dots = (x, y) => [0, 1, 2].map((i) => C(x + (i - 1) * 12, y, 3.5, `s dot d${i}`)).join('');
const lines = (x, y, n, w, c = 'g') => Array.from({ length: n }, (_, i) => R(x, y + i * 8, w - (i % 3) * 8, 3.5, c, 1.5)).join('');
const box = (x, y, w, h, c = 'c') => R(x, y, w, h, c, 1.5) + P(Array.from({ length: Math.floor((w - 6) / 6) }, (_, i) => `M${x + 6 + i * 6} ${y + 3.5}v${h - 7}`).join(''), 'rib');
const lamp = (x, y, st) => C(x, y, 3, st === 'off' ? 'g' : `lamp ${st === 'work' ? 'blink' : ''}`);
const cylinder = (x, y, w, h, c) => P(`M${x} ${y + 8}v${h - 16}a${w / 2} 8 0 0 0 ${w} 0v${16 - h}z`, c) + `<ellipse cx="${x + w / 2}" cy="${y + 8}" rx="${w / 2}" ry="8" class="${c} top"/>`;
const cloud = (c) => P('M30 66a18 18 0 0 1-2-36a24 24 0 0 1 45-8a19 19 0 0 1 21 14a15 15 0 0 1-3 30z', c);

const page = (st) => (st === 'ok' ? R(27, 15, 66, 9, 'c') + box(32, 29, 26, 20) + lines(64, 30, 3, 24)
  : st === 'bad' ? cross(60, 35, 10) : st === 'work' ? dots(60, 35) : lines(35, 26, 3, 46));

export const ART = {
  laptop: (st) => R(22, 10, 76, 50, 'i', 4) + R(27, 15, 66, 40, 'w') + page(st) + P('M12 62h96l-7 9H19z', 'g'),
  phone: (st) => `<g class="${st === 'bad' ? 'shake' : ''}">${R(42, 5, 36, 74, 'i', 6)}${R(46, 12, 28, 55, st === 'bad' ? 's' : 'w')}${C(60, 73, 2.5, 'g')}${st === 'bad' ? P('M52 47c4-4 1-17 8-17s4 13 8 17zM57 50a3 3 0 0 0 6 0', 'w') : st === 'work' ? lines(51, 28, 3, 18) + R(51, 54, 18, 6, 's', 2) : P('M66 46a11 11 0 1 1-8-17a9 9 0 0 0 8 17z', 'y')}</g>${st === 'bad' ? P('M33 24q-7 16 0 32M25 18q-11 22 0 44M87 24q7 16 0 32M95 18q11 22 0 44', 'ls ring') : ''}`,
  book: (st) => P('M60 20Q42 8 16 14v52q26-6 44 6z', 'w edge') + P('M60 20Q78 8 104 14v52q-26-6-44 6z', 'w edge') + lines(24, 24, 5, 28) + lines(70, 24, 5, 28) + (st === 'ok' ? R(68, 38, 32, 8, 's', 2) : st === 'bad' ? cross(85, 40) : st === 'work' ? C(84, 38, 13, 'ls none fat') + P('M93 48l10 11', 'ls fat') : ''),
  wall: (st) => {
    const rows = [0, 1, 2, 3, 4, 5].map((i) => [0, 1, 2, 3, 4].map((k) => { const x = 6 + k * 23 - (i % 2 ? 11 : 0); const a = Math.max(6, x); const b = Math.min(114, x + 21); return b > a ? R(a, 12 + i * 11, b - a, 9, 'brick', 1) : ''; }).join('')).join('');
    return `${rows + P('M42 78V44a18 18 0 0 1 36 0v34z', st === 'ok' ? 'w edge' : 'i')}${st === 'ok' ? P('M42 44l-12 7v30l12-3z', 'c') + P('M50 60h18m-6-6l6 6l-6 6', 'ls fat') : P('M54 30v48M66 30v48M44 52h32', 'lg') + (st === 'bad' ? C(60, 53, 12, 's') + P('M53 53h14', 'lw fat') : '')}`;
  },
  server: (st) => R(30, 6, 60, 70, 'i', 4) + [0, 1, 2].map((i) => R(35, 12 + i * 21, 50, 16, st === 'off' ? 'g' : 'steel', 2) + lamp(42, 20 + i * 21, st) + P(`M52 ${17 + i * 21}h27M52 ${23 + i * 21}h27`, 'lg')).join('') + (st === 'bad' || st === 'off' ? C(88, 70, 11, st === 'off' ? 'g' : 's') + P('M88 63v7M84 66a6 6 0 1 0 8 0', 'lw') : ''),
  app: (st) => R(20, 8, 80, 64, st === 'off' ? 'g' : 'w edge', 4) + R(20, 8, 80, 11, st === 'bad' ? 's' : st === 'off' ? 'i' : 'c', 4) + C(26, 13.5, 2, 'w') + C(33, 13.5, 2, 'w') + (st === 'off' || st === 'bad' ? P('M34 72l10-16l-8-10l14-10l-6-17', st === 'off' ? 'l' : 'ls fat') + cross(72, 45) : box(28, 27, 26, 18) + lines(60, 28, 3, 32) + (st === 'work' ? dots(60, 61) : R(28, 55, 30, 9, st === 'ok' ? 's' : 'g', 2))),
  folder: (st) => (st === 'work' ? R(44, 6, 36, 40, 'w edge', 2) + lines(50, 13, 3, 24, 's') : '') + P('M16 22h30l7 8h51v44H16z', 'amber') + P('M16 38h88v36H16z', 'y'),
  tray: (st) => (st === 'work' ? R(40, 10, 40, 44, 'w edge', 2) + lines(46, 18, 4, 28, 's') : '') + P('M14 40h16l8 14h44l8-14h16v32H14z', 'i') + R(44, 60, 32, 5, 'g', 2),
  hub: (st) => cloud('steel') + P('M48 34v22M48 46c0-8 18-2 18-14', 'lw') + C(48, 32, 4.5, 'w') + C(48, 57, 4.5, 'w') + C(66, 31, 4.5, 'y') + (st === 'bad' ? C(94, 62, 12, 's') + P('M89 57l10 10M99 57l-10 10', 'lw fat') : ''),
  // An image or a container that does not exist yet is only an outline.
  image: (st, text) => (!st && !text ? P('M20 32l40-14l40 14l-40 14zM20 32v28l40 14l40-14V32M60 46v28', 'l dash') : [0, 1, 2, 3].map((i) => P(`M60 ${50 - i * 11}l40 -12v9l-40 12l-40 -12v-9z`, st === 'ok' || st === '' ? ['i', 'c', 'c', 'y'][i] : 'g') + P(`M20 ${38 - i * 11 + 0}l40 -12l40 12l-40 12z`, `${['steel', 'c', 'c', 'y'][i]} top`)).slice(0, 4).map((x, i) => `<g transform="translate(0 ${18 - i * 1})">${x}</g>`).join('')),
  container: (st, text) => (st === 'off' || (!st && !text) ? P('M14 24h92v44H14z', 'l dash') + (st ? cross(60, 46) : '') : box(14, 24, 92, 44, st === 'bad' ? 's' : 'c') + P('M30 24V10M90 24V10M30 10h60', 'l') + R(38, 38, 44, 17, 'w', 2) + (st === 'work' ? dots(60, 47) : st === 'bad' ? P('M54 41l12 11M66 41l-12 11', 'ls fat') : st === 'ok' ? tick(59, 46, 0.7) : '')),
  volume: (st, text) => cylinder(32, 12, 56, 60, 'amber') + (/3 names/.test(text) ? R(40, 32, 40, 30, 'w', 2) + lines(45, 38, 3, 32, 's') : ''),
  database: (st) => cylinder(32, 46, 56, 30, st === 'bad' ? 's' : 'c') + cylinder(32, 26, 56, 30, st === 'bad' ? 's' : 'c') + cylinder(32, 6, 56, 30, st === 'bad' ? 's' : 'c') + (st === 'bad' ? R(48, 38, 24, 20, 'w', 3) + P('M53 38v-6a7 7 0 0 1 14 0v6', 'lw fat') : ''),
  bucket: (st) => P('M24 22h72l-9 54H33z', st === 'bad' ? 's' : 'c') + '<ellipse cx="60" cy="22" rx="36" ry="10" class="i"/>' + R(42, 8, 16, 18, 'w edge', 1) + R(60, 5, 18, 20, 'w edge', 1) + lines(45, 12, 2, 10) + lines(64, 10, 2, 10) + (st === 'bad' ? R(48, 46, 24, 18, 'w', 3) + P('M53 46v-5a7 7 0 0 1 14 0v5', 'lw fat') : ''),
  globe: (st) => C(60, 42, 34, 'sky') + P('M26 42h68M31 25h58M31 59h58M60 8v68M60 8q-28 34 0 68M60 8q28 34 0 68', 'lw') + [[40, 28], [80, 32], [50, 58], [76, 56]].map(([x, y], i) => C(x, y, 5, st === 'ok' ? 'y' : st === 'work' && i === 1 ? 'lamp blink' : 'i')).join(''),
  func: (st, text) => (/x [\d,]+/.test(text) ? R(30, 4, 72, 60, 'g', 4) + R(24, 9, 72, 60, 'steel', 4) : '') + R(18, 14, 72, 60, st === 'bad' ? 's' : st === '' || st === 'off' ? 'g' : 'i', 4) + P('M42 28q8 0 11 9l13 26M54 40L41 63', 'lw thick') + (st === 'work' ? P('M96 18l-10 18h9l-4 16l15-22h-9l6-12z', 'y') : st === '' ? T(98, 28, 'z', 'mid') : ''),
  queue: (st, text) => { const n = Number(/\d+/.exec(text)?.[0] ?? 0); const k = n > 3 ? 4 : n; return P('M6 28h108M6 62h108', 'l thick') + Array.from({ length: k }, (_, i) => R(88 - i * 26, 34, 21, 22, st === 'bad' ? 's' : 'y', 2) + P(`M${88 - i * 26} 36l10.5 9l10.5-9`, 'l')).join('') + (k ? '' : P('M34 45h48m-9-8l9 8l-9 8', 'lg')); },
  door: (st) => R(12, 8, 96, 66, 'steel', 4) + R(20, 15, 30, 7, 'g', 2) + lamp(26, 34, st) + P('M20 46h28M20 54h28M20 62h28', 'lg') + R(62, 18, 34, 56, 'i') + (st === 'ok' ? P('M62 18l-10 7v52l10 -3z', 'y') + P('M68 48h20m-7-7l7 7l-7 7', 'lw fat') : R(65, 21, 28, 53, st === 'bad' ? 's' : 'g') + C(87, 49, 2.5, 'w')),
  wish: (st, text) => R(32, 10, 56, 68, 'amber', 4) + R(37, 18, 46, 55, 'w', 2) + R(48, 5, 24, 10, 'i', 3) + T(60, 58, /\d+/.exec(text)?.[0] ?? '?', 'big'),
  loop: (st, text) => { const [, a, b] = /(\d+) of (\d+)/.exec(text) ?? []; return C(60, 42, 32, 'ls none fat') + P('M84 12l8 9l-12 3zM36 72l-8-9l12-3z', 's') + (a ? T(60, 50, `${a}/${b}`, 'mid') : st === 'work' ? T(60, 50, '0/3', 'mid') : P('M44 42q16-16 32 0q-16 16-32 0z', 'w edge') + C(60, 42, 5, 'i')); },
  crane: (st) => P('M26 78V10M20 78h14M26 14h78', 'l thick') + P('M27 34l18-18', 'l') + R(82, 10, 14, 8, 'i') + `<g class="${st === 'work' ? 'swing' : ''}">${P(`M89 18v${st === '' ? 12 : 26}`, 'l')}${st === '' ? P('M84 30h10v5', 'l') : box(72, 44, 34, 20, st === 'bad' ? 's' : 'c')}</g>`,
  rack: (st) => R(0, 0, 120, 16, 'i', 3) + lamp(10, 8, st) + lamp(20, 8, st) + P('M34 6h60M34 11h60', 'lg') + (st === 'off' ? P('M103 4l8 8M111 4l-8 8', 'lw') : ''),
  ship: () => P('M0 2h120q-6 22-22 26H20Q6 22 0 2z', 'i') + P('M9 18h100q-4 7-11 10H20q-7-3-11-10z', 'r') + P('M4 32q8-6 16 0t16 0t16 0t16 0t16 0t16 0t16 0', 'wave'),
  tests: (st) => R(26, 5, 56, 72, 'w edge', 3) + [0, 1, 2].map((i) => (st === '' ? R(33, 15 + i * 20, 9, 9, 'g', 2) : st === 'bad' && i === 2 ? P('M33 55l9 9M42 55l-9 9', 'ls fat') : st === 'work' && i ? R(33, 15 + i * 20, 9, 9, 'g', 2) : P(`M32 ${20 + i * 20}l4 5l8-10`, 'lgreen fat')) + R(49, 18 + i * 20, 26, 4, 'g', 2)).join('') + C(88, 52, 13, `${st ? 'ls' : 'l'} none fat`) + P('M97 62l10 12', `${st ? 'ls' : 'l'} fat`),
  factory: (st) => (st === 'work' ? C(88, 7, 5, 'g smoke') + C(96, 3, 4, 'g smoke d1') : '') + P('M12 76V40l22-14v14l22-14v14l22-14V76z', st === 'off' ? 'g' : 'steel') + R(82, 14, 12, 62, st === 'off' ? 'g' : 'i') + R(78, 40, 30, 36, st === 'off' ? 'g' : 'steel') + [0, 1, 2].map((i) => R(20 + i * 20, 50, 11, 9, st === 'work' ? 'y' : 'i')).join('') + (st === 'ok' ? box(74, 58, 40, 18) : ''),
  shelves: (st) => P('M14 78V10M106 78V10M14 30h92M14 53h92M14 76h92', 'l thick') + box(20, 14, 24, 14, 'g') + box(48, 14, 24, 14, 'g') + box(20, 37, 24, 14, 'g') + box(76, 60, 24, 14, 'g') + (st === 'ok' ? box(50, 36, 34, 16) : ''),
  users: (st) => [[30, 34], [90, 34], [60, 28]].map(([x, y]) => P(`M${x - 18} 78q0-22 18-22t18 22z`, 'c') + C(x, y, 14, 'skin') + C(x - 5, y - 2, 1.7, 'i') + C(x + 5, y - 2, 1.7, 'i') + P(st === 'bad' ? `M${x - 6} ${y + 8}q6-7 12 0` : st === 'ok' ? `M${x - 6} ${y + 4}q6 7 12 0` : `M${x - 5} ${y + 6}h10`, 'l face')).join(''),
  gate: (st) => R(14, 18, 14, 60, 'steel') + R(92, 18, 14, 60, 'steel') + P('M10 18h100l-8-10H18z', 'i') + (st === 'bad' ? R(28, 46, 64, 9, 's', 2) + P('M38 46l-6 9M54 46l-6 9M70 46l-6 9M86 46l-6 9', 'lw') : P('M46 78l8-34h12l8 34z', 'g') + (st === 'ok' ? P('M60 72V50m-7 7l7-7l7 7', 'ls fat') : '')),
  split: (st) => R(40, 24, 40, 36, 'i', 5) + P('M8 42h26m-7-6l7 6l-7 6', 'l fat') + P('M80 34l26-18m-9 0h9v9M80 50l26 18m-9 0h9v-9', 'ls fat') + C(60, 42, 7, 'lamp'),
  dial: (st) => P('M16 66a44 44 0 0 1 88 0z', 'w edge') + P('M27 62a33 33 0 0 1 9-22', 'lgreen thick') + P('M84 40a33 33 0 0 1 9 22', 'lr thick') + P(st === 'bad' ? 'M60 66l24-20' : st === 'work' ? 'M60 66l10-29' : 'M60 66l-20-20', 'l fat') + C(60, 66, 6, 'i'),
  code: (st, text) => R(26, 6, 68, 72, 'i', 3) + (text === 'nothing' ? '' : P('M42 20q-6 0-6 6v8l-5 5l5 5v8q0 6 6 6M78 20q6 0 6 6v8l5 5l-5 5v8q0 6-6 6', 'ly') + lines(46, 28, 4, 30, st === 'work' ? 's' : 'g')),
  notebook: (st, text) => R(28, 6, 66, 72, 'c', 3) + R(38, 12, 50, 60, 'w', 2) + [0, 1, 2, 3, 4].map((i) => C(33, 16 + i * 13, 2.5, 'w')).join('') + (/=/.test(text) ? lines(44, 24, 4, 38) + R(44, 58, 30, 6, 's', 2) : ''),
  plan: (st, text) => { const m = /^(-\/\+|[+~-])/.exec(text)?.[1]; return R(28, 5, 64, 74, 'w edge', 3) + (m ? T(60, m === '~' ? 68 : 58, m, `sign ${m.length > 1 ? 'two' : ''}`) : st === 'work' ? dots(60, 42) : st === 'ok' ? tick(58, 42, 1.4) : lines(38, 20, 6, 44)); },
  button: (st) => P('M18 58h84l8 18H10z', 'g') + R(30, st === 'ok' || st === 'work' ? 46 : 40, 60, 14, 'i', 4) + P(`M36 ${st === 'ok' || st === 'work' ? 46 : 40}a24 22 0 0 1 48 0z`, st === '' ? 'r' : 'lamp'),
  cloud: (st, text) => { const none = text === '' || text === 'empty'; const big = /LARGE/.test(text); const y = big ? 26 : 38; return cloud(st === 'off' ? 'g' : 'sky') + (none ? '' : R(big ? 40 : 48, y, big ? 38 : 22, 64 - y, 'i', 2) + Array.from({ length: big ? 4 : 2 }, (_, i) => R(big ? 44 : 51, y + 4 + i * 9, big ? 30 : 16, 5, st === 'bad' ? 's' : 'c', 1)).join('')); },
  chart: (st, text, all) => R(14, 6, 92, 70, 'i', 4) + P('M24 14v52h74', 'lg') + P('M24 34h74', 'dash ly') + P(all.app?.[0] === 'bad' ? 'M26 58l14-3l12 4l10-34l12 3l10-6l12 3' : 'M26 58l14-3l12 4l12-5l12 3l10-4l12 3', all.app?.[0] === 'bad' ? 'lr fat' : 'lgreen fat'),
  hourglass: (st, text) => (/FIRING/.test(text) ? P('M60 6q26 24 22 46a22 24 0 0 1-44 0q0-12 8-20q2 8 7 9q-3-18 7-35z', 'r') + P('M60 40q11 12 9 21a9 11 0 0 1-18 0q0-9 9-21z', 'y') : R(34, 5, 52, 7, 'i', 2) + R(34, 72, 52, 7, 'i', 2) + P('M40 12h40q0 20-16 30q16 10 16 30H40q0-20 16-30q-16-10-16-30z', 'w edge') + (st === 'work' ? P('M46 24h28q-4 10-14 16q-10-6-14-16z', 'y') + P('M44 72q4-12 16-12t16 12z', 'y') + P('M60 40v20', 'ly drip') : P('M43 72q4-20 17-20t17 20z', 'y'))),
  bell: (st) => `<g class="${st === 'work' ? 'shake' : ''}">${P('M28 60c10-8 4-46 32-46s22 38 32 46z', st === 'work' ? 'y' : 'g')}${C(60, 11, 5, 'i')}${P('M50 64a10 10 0 0 0 20 0z', 'i')}</g>`,
};

// Places that hold things, such as Pods or commits, show them as a list in the picture.
export const HOLDS = { rack: 'inside', ship: 'above', hub: 'chain', laptop: 'chain' };
export const drawing = (kind, place, all) => `<svg viewBox="0 0 120 ${{ rack: 16, ship: 36 }[kind] ?? 84}" aria-hidden="true">${ART[kind](...place.slice(0, 2), all)}</svg>`;
