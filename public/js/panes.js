// A bar between two panels that can be dragged, or moved with the arrow keys, to share the space differently.
// The size is a percentage in a CSS variable, so it still fits after the window changes. The CSS sets the limits.
const read = (key) => { try { const n = Number.parseFloat(localStorage.getItem(key)); return n > 0 && n < 100 ? n : null; } catch { return null; } };
const write = (key, n) => { try { if (n == null) localStorage.removeItem(key); else localStorage.setItem(key, n.toFixed(2)); } catch { /* storage is blocked, so the size lasts for this page */ } };

export function divider(bar, { name, resized = () => {} }) {
  const box = bar.parentElement;
  const tall = bar.getAttribute('aria-orientation') === 'horizontal';
  const key = `drydock-size-${name}`;
  const span = () => { const r = box.getBoundingClientRect(); return tall ? [r.top, r.height] : [r.left, r.width]; };
  const edge = () => { const r = bar.getBoundingClientRect(); return tall ? r.top : r.left; };
  const size = () => { const [from, all] = span(); return all ? ((edge() - from) / all) * 100 : 0; };
  let own = read(key);

  const tell = () => bar.setAttribute('aria-valuenow', Math.round(size()));
  function set(n) {
    resized(() => { if (n == null) box.style.removeProperty(`--${name}`); else box.style.setProperty(`--${name}`, `${n}%`); });
    // Past a limit the panel stops, so remember where it really is.
    own = n == null ? null : size();
    tell();
  }
  const keep = () => write(key, own);

  let grip = null;
  bar.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    e.preventDefault();
    bar.focus({ preventScroll: true });
    bar.setPointerCapture(e.pointerId);
    grip = (tall ? e.clientY : e.clientX) - edge();
    bar.classList.add('is-held');
  });
  bar.addEventListener('pointermove', (e) => {
    if (grip == null) return;
    const [from, all] = span();
    set(Math.max(0, Math.min(100, (((tall ? e.clientY : e.clientX) - grip - from) / all) * 100)));
  });
  const drop = () => { if (grip == null) return; grip = null; bar.classList.remove('is-held'); keep(); };
  bar.addEventListener('pointerup', drop);
  bar.addEventListener('pointercancel', drop);
  bar.addEventListener('dblclick', () => { set(null); keep(); });
  bar.addEventListener('keydown', (e) => {
    const to = { [tall ? 'ArrowUp' : 'ArrowLeft']: size() - 3, [tall ? 'ArrowDown' : 'ArrowRight']: size() + 3, Home: 0, End: 100, Enter: null }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    set(to == null ? null : Math.max(0, Math.min(100, to)));
    keep();
  });
  bar.addEventListener('focus', tell);
  if (own != null) box.style.setProperty(`--${name}`, `${own}%`);
  tell();
}
