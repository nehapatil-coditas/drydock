// Every sound is generated here with Web Audio, so there are no files to load.
// Sound only repeats what the screen already shows, and the mute button is remembered.
const KEY = 'drydock-sound';
let on = true;
try { on = localStorage.getItem(KEY) !== 'off'; } catch { /* storage is blocked, so the choice lasts for this page */ }
let ctx = null;
let out = null;
const last = {};

export const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function audio() {
  if (!on || typeof AudioContext === 'undefined' || navigator.userActivation?.hasBeenActive === false) return null;
  if (!ctx) {
    ctx = new AudioContext();
    out = ctx.createDynamicsCompressor();
    const g = ctx.createGain();
    g.gain.value = 0.5;
    out.connect(g).connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function shape(vol, at, len) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(vol, at + Math.min(0.012, len / 4));
  g.gain.exponentialRampToValueAtTime(0.0001, at + len);
  g.connect(out);
  return g;
}
function tone(f, len, { at = 0, to = f, type = 'sine', vol = 0.2 } = {}) {
  const t = ctx.currentTime + at;
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f, t);
  o.frequency.exponentialRampToValueAtTime(to, t + len);
  o.connect(shape(vol, t, len));
  o.start(t);
  o.stop(t + len);
}
function noise(f, len, { at = 0, to = f, vol = 0.2, q = 1 } = {}) {
  const t = ctx.currentTime + at;
  const b = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * len), ctx.sampleRate);
  const d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const s = ctx.createBufferSource();
  s.buffer = b;
  const flt = ctx.createBiquadFilter();
  flt.type = 'bandpass';
  flt.Q.value = q;
  flt.frequency.setValueAtTime(f, t);
  flt.frequency.exponentialRampToValueAtTime(to, t + len);
  s.connect(flt).connect(shape(vol, t, len));
  s.start(t);
}

const SOUNDS = {
  key: () => noise(2600 + Math.random() * 900, 0.022, { vol: 0.07, q: 2 }),
  click: () => tone(520, 0.05, { to: 380, type: 'triangle', vol: 0.12 }),
  run: () => tone(330, 0.07, { to: 440, type: 'triangle', vol: 0.12 }),
  error: () => { tone(190, 0.14, { to: 140, type: 'triangle', vol: 0.24 }); tone(142, 0.18, { at: 0.09, to: 110, type: 'triangle', vol: 0.2 }); },
  step: () => { tone(523, 0.16, { vol: 0.18 }); tone(784, 0.3, { at: 0.09, vol: 0.18 }); },
  win: () => [392, 523, 659, 784].forEach((f, i) => { tone(f, 0.45, { at: i * 0.11, vol: 0.16 }); tone(f / 2, 0.45, { at: i * 0.11, type: 'triangle', vol: 0.09 }); }),
  alarm: () => [0, 0.24, 0.48].forEach((at) => tone(740, 0.15, { at, to: 620, type: 'triangle', vol: 0.18 })),
  crane: () => { tone(92, 0.7, { to: 128, type: 'sawtooth', vol: 0.035 }); noise(420, 0.7, { to: 620, vol: 0.03, q: 4 }); },
  clank: () => { noise(900, 0.12, { to: 300, vol: 0.32, q: 1.5 }); tone(210, 0.26, { to: 150, type: 'triangle', vol: 0.22 }); tone(633, 0.18, { vol: 0.05 }); },
  splash: () => noise(700, 1.1, { to: 260, vol: 0.12, q: 0.7 }),
  packet: () => tone(880, 0.06, { to: 1175, vol: 0.09 }),
  drop: () => tone(240, 0.12, { to: 90, type: 'triangle', vol: 0.18 }),
};

export function play(name) {
  const t = performance.now();
  if (t - (last[name] ?? -1000) < 45) return;
  last[name] = t;
  if (!audio()) return;
  try { SOUNDS[name](); } catch { return; }
  document.dispatchEvent(new CustomEvent('drydock-sound', { detail: name }));
}

// The mute button sits in the page header on both pages.
const page = typeof document === 'undefined' ? null : document; // tests import this without a browser
const bar = page?.querySelector('.top');
if (bar) {
  const b = document.createElement('button');
  b.className = 'mute';
  b.dataset.testid = 'sound-toggle-button';
  const show = () => { b.textContent = on ? 'Sound on' : 'Sound off'; b.setAttribute('aria-pressed', String(on)); b.setAttribute('aria-label', 'Sound'); };
  b.onclick = () => { on = !on; try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* not remembered */ } show(); play('step'); };
  show();
  bar.append(b);
}
page?.addEventListener('click', (e) => { if (e.target.closest?.('button:not(.mute, .cmd, [data-traffic]), .btn')) play('click'); });
