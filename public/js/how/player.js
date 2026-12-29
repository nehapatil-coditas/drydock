// Shows a scene: places, lines between them, things that travel, and an explanation for each step.
import { placesOf, linksOf, frames } from './scenes.js';
import { drawing, HOLDS } from './art.js';
import { esc } from '../viz.js';
import { play, calm } from '../sound.js';

const readingTime = (s) => 1600 + s.length * 38;

// links: where to go next. crumb: the list this page belongs to. extra: what stands below the picture. onPlace: called with the ID of a place that was clicked.
export function scenePage(app, scene, { links, crumb = ['#/how', 'Simulations'], extra = '', onPlace = null }) {
  const $ = (s) => app.querySelector(s);
  const choice = Object.fromEntries(scene.choices.map((c) => [c.id, c.options[0][0]]));
  let list = frames(scene, choice);
  let at = -1;
  let timer = null;
  let moving = [];
  let guess = null;
  document.title = `${scene.title} - DevOps by Doing`;
  app.innerHTML = `<div class="wrap how t-${scene.track}"><p class="crumb"><a href="${crumb[0]}">${crumb[1]}</a></p><h1>${esc(scene.title)}</h1><p class="goal">${esc(scene.goal)}</p>
    <div class="choices">${scene.choices.map((c) => `<fieldset class="choice"><legend>${esc(c.label)}</legend><div>${c.options.map(([v, t]) => `<button type="button" data-c="${c.id}" data-v="${v}" data-testid="how-${c.id}-${v}">${esc(t)}</button>`).join('')}</div></fieldset>`).join('')}</div>
    <div class="stage" id="stage" role="group" aria-label="Picture of the system"></div>
    <section class="tell"><div id="ask"><p class="say">${esc(scene.guess.q)}</p><p class="actions">${scene.guess.a.map(([t], i) => `<button class="btn ghost" data-guess="${i}" data-testid="how-guess-${i}">${esc(t)}</button>`).join('')}<button class="link" data-guess="" data-testid="how-watch-button">Just watch</button></p></div>
      <div id="story"><p class="count" id="count"></p><p class="say" id="say" aria-live="polite"></p><p class="verdict" id="verdict" role="status"></p><p class="run" id="cmd"></p>
      <p class="actions"><button class="btn" id="play" data-testid="how-play-button">Play</button><button class="btn ghost" id="back" data-testid="how-back-button">Back</button><button class="btn ghost" id="next" data-testid="how-next-button">Next step</button></p></div></section>
    ${extra}<section class="after"><h2>Go further</h2><p class="actions">${links}</p></section></div>`;
  const stage = $('#stage');

  function draw() {
    const places = placesOf(scene, choice);
    const wide = stage.clientWidth >= 720;
    const cols = Math.max(...Object.values(places).map((p) => p[1]));
    const turn = !wide && cols > 3; // long chains run from top to bottom on a phone
    stage.innerHTML = `<svg aria-hidden="true"></svg>${Object.entries(places).map(([id, [label, , , kind]]) => `<div class="place" data-id="${id}" data-kind="${kind}"><div class="art ${HOLDS[kind] ?? ''}"><ul></ul><i></i></div><div><b>${esc(label)}</b><span></span></div></div>`).join('')}`;
    for (const [id, [, c, r, , rows]] of Object.entries(places)) { const el = stage.querySelector(`[data-id="${id}"]`); el.style.gridColumn = turn ? r : c; el.style.gridRow = turn ? c : rows ? `${r} / span ${rows}` : r; }
    stage.classList.toggle('tall', wide && Object.values(places).some((p) => p[2] > 2));
    stage.style.gridTemplateColumns = `repeat(${turn ? Math.max(...Object.values(places).map((p) => p[2])) : cols}, minmax(0, 1fr))`;
  }

  const middle = (id) => { const a = stage.querySelector(`[data-id="${id}"]`).getBoundingClientRect(); const b = stage.getBoundingClientRect(); return [a.left - b.left + a.width / 2, a.top - b.top + a.height / 2]; };
  function lines() {
    const svg = stage.querySelector('svg');
    svg.setAttribute('viewBox', `0 0 ${stage.clientWidth} ${stage.clientHeight}`);
    svg.innerHTML = linksOf(scene, choice).map(([a, b]) => { const [x1, y1] = middle(a); const [x2, y2] = middle(b); return `<path d="M${x1} ${y1}L${x2} ${y2}"/>`; }).join('');
  }

  async function travel(trips) {
    const mine = {};
    moving = [mine];
    for (const [from, to, what] of trips) {
      if (moving[0] !== mine) return;
      const [x1, y1] = middle(from);
      const [x2, y2] = middle(to);
      const el = document.createElement('i');
      el.className = `parcel ${/^commit/i.test(what) ? 'commit' : /Pod|shop|web-|layers|start$/.test(what) ? 'crate' : 'letter'}`;
      el.textContent = what;
      stage.append(el);
      const w = el.offsetWidth / 2;
      const h = el.offsetHeight / 2;
      // The label stays inside the picture, also at its edges.
      const fit = (x) => Math.max(0, Math.min(stage.clientWidth - 2 * w, x - w));
      const go = el.animate([{ transform: `translate(${fit(x1)}px, ${y1 - h}px)`, opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.85 }, { transform: `translate(${fit(x2)}px, ${y2 - h}px)`, opacity: 0 }], { duration: trips.length > 1 ? 800 : 1100, easing: 'ease-in-out' });
      mine.el = el;
      play('packet');
      await go.finished.catch(() => {});
      el.remove();
    }
  }

  function show(i, forward) {
    at = i;
    const f = list[at];
    moving[0]?.el?.remove();
    moving = [];
    const start = at < 0;
    for (const el of stage.querySelectorAll('.place')) {
      const [status, text, items] = start ? ['', '', []] : f.places[el.dataset.id];
      el.className = `place k-${el.dataset.kind} ${status && `is-${status}`}`;
      // Draw again only what has changed, so a movement does not start over.
      const kind = el.dataset.kind;
      const pic = kind === 'layer' ? '' : drawing(kind, [status, text], start ? {} : f.places);
      const art = el.querySelector('.art > i');
      if (art.pic !== pic) { art.innerHTML = pic; art.pic = pic; }
      el.querySelector('span').textContent = text;
      el.querySelector('ul').innerHTML = items.map((x) => `<li class="${/!$/.test(x) ? 'bad' : ''}">${esc(x.replace(/!$/, ''))}</li>`).join('');
    }
    lines();
    $('#ask').hidden = !start;
    $('#story').hidden = start;
    $('#count').textContent = start ? '' : `Step ${at + 1} of ${list.length}`;
    $('#verdict').textContent = start || !f.end || guess === null ? '' : verdict();
    $('#say').textContent = start ? '' : f.say;
    $('#cmd').innerHTML = start || !f.cmd ? '' : `<code>${esc(f.cmd)}</code>`;
    $('.tell').className = `tell ${start ? 'asking' : f.end ? `end-${f.end}` : ''}`;
    $('#back').disabled = start;
    $('#next').disabled = at === list.length - 1;
    $('#play').textContent = timer ? 'Pause' : at === list.length - 1 ? 'Play again' : 'Play';
    if (!start && forward) {
      follow([...Object.keys(f.set ?? {}), ...f.go.flatMap((g) => g.slice(0, 2))]);
      if (f.go.length && !calm()) travel(f.go);
      if (f.end) play(f.end === 'good' ? 'win' : 'error');
      else if (Object.values(f.set ?? {}).some(([s]) => s === 'bad')) play('drop');
    }
  }

  function verdict() {
    const right = scene.guess.right(choice);
    return guess === right ? 'Your guess was right.' : `You guessed: ${scene.guess.a[guess][0]}. The answer is: ${scene.guess.a[right][0]}.`;
  }

  // On a small screen the text covers the lower part, so keep the places of this step above it.
  function follow(ids) {
    const boxes = ids.map((id) => stage.querySelector(`[data-id="${id}"]`).getBoundingClientRect());
    const room = $('.tell').getBoundingClientRect().top - 12;
    if (!boxes.length ) return;
    const top = Math.min(...boxes.map((b) => b.top));
    const bottom = Math.max(...boxes.map((b) => b.bottom));
    if (top >= 8 && bottom <= room) return;
    scrollBy({ top: bottom - top > room - 8 ? top - 8 : top < 8 ? top - 8 : bottom - room, behavior: calm() ? 'auto' : 'smooth' });
  }

  const stop = () => { clearTimeout(timer); timer = null; };
  function auto() {
    stop();
    const i = at + 1;
    if (i < list.length - 1) timer = setTimeout(auto, readingTime(list[i].say) + list[i].go.length * 500);
    show(i, true);
  }
  const reset = () => { stop(); guess = null; list = frames(scene, choice); draw(); show(-1); };
  const mark = () => app.querySelectorAll('[data-c]').forEach((b) => b.setAttribute('aria-pressed', String(choice[b.dataset.c] === b.dataset.v)));

  $('.choices').onclick = (e) => { const b = e.target.closest('[data-c]'); if (!b) return; choice[b.dataset.c] = b.dataset.v; mark(); reset(); };
  stage.classList.toggle('open', Boolean(onPlace));
  if (onPlace) stage.onclick = (e) => { const p = e.target.closest('.place'); if (p) onPlace(p.dataset.id); };
  $('#ask').onclick = (e) => { const b = e.target.closest('[data-guess]'); if (!b) return; guess = b.dataset.guess === '' ? null : Number(b.dataset.guess); auto(); $('#play').focus({ preventScroll: true }); };
  $('#play').onclick = () => { if (timer) { stop(); show(at); } else { if (at === list.length - 1) at = -1; auto(); } };
  $('#next').onclick = () => { stop(); if (at < list.length - 1) show(at + 1, true); };
  $('#back').onclick = () => { stop(); if (at >= 0) show(at - 1); };
  let width = 0;
  const watch = new ResizeObserver(() => { if (stage.clientWidth !== width) { width = stage.clientWidth; draw(); show(at); } else lines(); });
  mark();
  draw();
  show(-1);
  watch.observe(stage);
  return () => { stop(); watch.disconnect(); };
}
