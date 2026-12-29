// A lesson: short text, examples that run in the simulator, a live diagram and a few questions.
import { lessonFor, lessonWorld, trackOf } from './learn/index.js';
import { KIT } from './learn/kit.js';
import { drawView, sendTraffic, viewName, esc } from './viz.js';
import { play } from './sound.js';
import { pic } from './live.js';
import { isWide } from './terminal.js';

export const rich = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
const where = (w) => (w.cwd === w.env.HOME ? '~' : w.cwd.replace(`${w.env.HOME}/`, '~/'));

const example = (n, cmd) => `<div class="try" data-n="${n}"><form><span class="t-prompt">$</span><textarea rows="1" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" enterkeyhint="go" aria-label="${n === 'free' ? 'Try any command' : 'Example command. You can change it.'}" data-testid="lesson-command-${n}">${esc(cmd)}</textarea><button data-testid="lesson-run-${n}">Run</button></form><div class="t-out" aria-live="polite"></div></div>`;

// The commands of a lab with a short explanation. In a lab they are buttons that fill the prompt.
export const kitList = (id, buttons) => `<ul class="kit">${(KIT[id] ?? []).map(([c, d], i) => `<li>${buttons ? `<button data-kit="${esc(c)}" data-testid="kit-${i}">${esc(c)}</button>` : `<code>${esc(c)}</code>`}<span>${rich(d)}</span></li>`).join('')}</ul>`;

export function lessonPage(app, id, { store, next, scene }) {
  const l = lessonFor(id);
  const track = trackOf(id);
  const $ = (s, el = app) => el.querySelector(s);
  const journey = l.parts.find((p) => p.journey);
  const tries = l.parts.flatMap((p) => p.tries ?? []);
  let n = 0;
  const part = (p) => `<section${p === journey ? ' id="journey"' : ''}><h2>${esc(p.h)}</h2>${p.p.map((x) => `<p>${rich(x)}</p>`).join('')}
    ${p.flow ? `<ol class="flow">${p.flow.map(([a, b]) => `<li><b>${rich(a)}</b>${b ? `<span>${rich(b)}</span>` : ''}</li>`).join('')}</ol>` : ''}
    ${p.table ? `<dl class="ref">${p.table.map(([a, b]) => `<div><dt><code>${esc(a)}</code></dt><dd>${rich(b)}</dd></div>`).join('')}</dl>` : ''}
    ${p.code ? `<pre tabindex="0">${esc(p.code)}</pre>` : ''}${(p.tries ?? []).map((t) => example(n++, t.cmd)).join('')}${(p.after ?? []).map((x) => `<p>${rich(x)}</p>`).join('')}</section>`;

  document.title = `${l.title} - DevOps by Doing`;
  app.innerHTML = `<div class="wrap lesson t-${track?.id ?? 'start'}"><article>
    <p class="crumb"><a href="#/">Learn</a> / ${esc(track?.name ?? 'Start here')}</p><h1>${esc(l.title)}</h1><p class="goal">${rich(l.goal)}</p>${scene ? `<p class="watch"><a href="#/how/${scene.id}" data-testid="lesson-scene-link">Watch it first: ${esc(scene.title)}</a></p>` : ''}
    <div class="gauge" role="progressbar" aria-label="This lesson" aria-valuemin="0" aria-valuemax="${tries.length + l.quiz.length}"><div>${'<i></i>'.repeat(tries.length + l.quiz.length)}</div><span></span></div>
    ${l.view ? '<p class="quiet">Press Run on each example. You can also change the command first.</p>' : ''}
    ${l.parts.map(part).join('')}
    ${KIT[id] ? `<section id="kit"><h2>Commands for the lab</h2><p>You do not have to memorise them. The same list stands next to the terminal in the lab. Replace the words in CAPITALS with your own.</p>${kitList(id)}</section>` : ''}
    <section><h2>A common mistake</h2><p>${rich(l.slip)}</p></section>
    <section id="quiz"><h2>Check yourself</h2>${l.quiz.map((q, i) => `<fieldset data-q="${i}"><legend>${rich(q.q)}</legend>${q.a.map((a, j) => `<button type="button" data-a="${j}" aria-pressed="false" data-testid="lesson-answer-${i}-${j}">${rich(a)}</button>`).join('')}<p class="why" role="status"></p></fieldset>`).join('')}</section>
    <section class="onward" id="onward"></section></article>
    ${l.view ? `<aside aria-label="Live diagram"><h2>${viewName(l.view)}, live</h2><div class="view" tabindex="0"></div><p class="quiet">Try anything else on this system:</p>${example('free', '')}</aside>` : ''}
    ${journey ? `<aside aria-label="The journey in pictures"><h2>From an idea to your users</h2><ol class="journey">${journey.journey.map(([name, text, kind, says, topic, sim]) => `<li class="t-${topic}"><a href="#/how/${sim}" data-testid="journey-${sim}">${pic(kind, says)}<span><b>${esc(name)}</b>${esc(text)}</span></a></li>`).join('')}</ol><p class="quiet">Choose a step to watch how it works.</p></aside>` : ''}</div>`;

  function onward() {
    const done = store.learned(id);
    const nx = next({ kind: 'learn', id });
    $('#onward').innerHTML = `<h2>${done ? 'Lesson learned' : nx.kind === 'lab' ? 'Now practise it' : 'What comes next'}</h2>
      <p>${nx.kind === 'lab' ? 'The lab gives you a task and a terminal. The commands you need are listed next to it, and there are hints if you get stuck.' : 'Keep going while it is fresh.'}${done ? '' : ' Answer the questions above to mark this lesson as learned.'}</p>
      <p class="actions"><a class="btn" href="${nx.href}" data-testid="lesson-next-link">${esc(nx.label)}</a></p>`;
  }
  onward();

  // ---- questions
  const right = new Set();
  const ran = new Set();
  // The strip at the top fills with every example that ran and every right answer.
  function gauge() {
    const box = $('.gauge');
    const all = tries.length + l.quiz.length;
    const n = store.learned(id) && !ran.size && !right.size ? all : ran.size + right.size;
    [...box.firstChild.children].forEach((x, i) => { x.className = i < n ? 'is-full' : ''; });
    box.classList.toggle('is-done', n === all);
    box.setAttribute('aria-valuenow', n);
    box.lastChild.textContent = `${n} of ${all}`;
  }
  gauge();
  $('#quiz').onclick = (e) => {
    const b = e.target.closest('[data-a]');
    if (!b) return;
    const box = b.closest('[data-q]');
    const q = l.quiz[box.dataset.q];
    const ok = Number(b.dataset.a) === q.right;
    box.querySelectorAll('[data-a]').forEach((x) => { x.className = x === b ? (ok ? 'yes' : 'no') : ''; x.setAttribute('aria-pressed', String(x === b)); });
    $('.why', box).innerHTML = ok ? `<b>Right.</b> ${rich(q.why)}` : '<b>Not quite.</b> Try another answer.';
    if (ok) right.add(box.dataset.q); else right.delete(box.dataset.q);
    gauge();
    const finished = right.size === l.quiz.length && !store.learned(id);
    play(finished ? 'win' : ok ? 'step' : 'error');
    if (finished) { store.learn(id); onward(); }
  };
  // On a wide screen the picture stays beside the text. On a narrow one it follows what it belongs to.
  const aside = $('aside');
  const narrow = matchMedia('(max-width: 999px)');
  const place = () => { if (!narrow.matches) $('.lesson').append(aside); else if (journey) $('#journey').append(aside); else ([...app.querySelectorAll('article .ran')].pop() ?? $('article .try')).after(aside); };
  narrow.addEventListener('change', place);
  place();
  if (!l.view) return () => narrow.removeEventListener('change', place);

  // ---- examples
  let w = lessonWorld(l);
  const view = $('.view', aside);
  const free = $('[data-n=free]');
  const draw = () => { drawView(l.view, w, view); $('.t-prompt', free).textContent = `${where(w)} $`; };
  const exec = (cmd) => { try { return w.exec(cmd); } catch (e) { console.error(e); return { out: '', err: 'The simulator hit an internal error.', code: 1 }; } };
  const fit = (t) => { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; };
  // Output in columns keeps its shape and scrolls sideways. Other text wraps.
  const line = (out, text, cls) => { if (!text) return; const d = document.createElement('div'); d.className = /\S {2,}\S/.test(text) ? `${cls} grid` : isWide(text) ? `${cls} wide` : cls; d.textContent = text.replace(/\n$/, ''); out.append(d); };

  function run(box) {
    const input = $('textarea', box);
    const cmd = input.value.trim();
    if (!cmd) return;
    const isFree = box === free;
    const i = Number(box.dataset.n);
    // An example always starts from the state its lesson describes, whatever was typed before.
    if (!isFree) { w = lessonWorld(l); for (const t of tries.slice(0, i)) exec(t.cmd); $('.t-prompt', box).textContent = `${where(w)} $`; }
    w.nest = null; w.pending = null; w.edit = null;
    const same = !isFree && cmd === tries[i].cmd;
    const r = exec(cmd);
    const out = $('.t-out', box);
    out.replaceChildren();
    if (isFree) line(out, `$ ${cmd}`, 'cmd');
    line(out, r.out, '');
    line(out, r.err, r.code ? 'err' : 'note');
    if (w.nest || w.pending || w.edit) line(out, 'This command opens an interactive session. Use it in the lab, where the terminal supports it.', 'note');
    else if (!r.out && !r.err) line(out, '(no output)', 'dim');
    $('.say', box)?.remove();
    if (!isFree) {
      const say = document.createElement('p');
      say.className = 'say';
      say.innerHTML = same ? rich(tries[i].note) : 'You changed the command. <button type="button">Put the original back</button>';
      if (!same) $('button', say).onclick = () => { input.value = tries[i].cmd; fit(input); run(box); input.focus(); };
      box.append(say);
      box.classList.add('ran');
      ran.add(i);
      gauge();
      if (narrow.matches) box.after(aside);
    } else { input.value = ''; fit(input); }
    play(r.code && !(same && tries[i].fails) ? 'error' : 'run');
    draw();
  }

  const refit = () => app.querySelectorAll('.try textarea').forEach(fit);
  addEventListener('resize', refit);
  document.fonts.ready.then(refit);
  app.querySelectorAll('.try').forEach((box) => {
    const input = $('textarea', box);
    $('form', box).onsubmit = (e) => { e.preventDefault(); run(box); };
    input.oninput = () => fit(input);
    input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run(box); } };
  });
  const offer = (cmd) => { const t = $('textarea', free); t.value = cmd; fit(t); t.focus(); };
  view.onclick = (e) => {
    const s = e.target.closest('[data-traffic]');
    if (s) { sendTraffic(s, w, view); return; }
    const c = e.target.closest('[data-cmd]');
    if (c) { play('click'); offer(c.dataset.cmd); }
  };
  view.onkeydown = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.commit')) { e.preventDefault(); offer(e.target.dataset.cmd); } };
  draw();
  refit();
  return () => { narrow.removeEventListener('change', place); removeEventListener('resize', refit); };
}
