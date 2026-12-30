import { TRACKS, incidents, ALL, BREAKS, byId, createWorld, act } from './labs/index.js';
import { Store, serialize, deserialize, empty, LIMITS } from './progress.js';
import { drawView, sendTraffic, viewsFor, viewName, esc } from './viz.js';
import { drawShip, runShip } from './ship.js';
import { play } from './sound.js';
import { Terminal } from './terminal.js';
import { divider } from './panes.js';
import { REFERENCE } from './reference.js';
import { LESSONS, PATH, START, lessonFor, trackOf } from './learn/index.js';
import { WORDS } from './learn/words.js';
import { SCENES, placesOf, sceneFor, sceneOf } from './how/scenes.js';
import { pic, topicPic, liven } from './live.js';
import { drawShop, runShop } from './shop.js';
import { scenePage } from './how/player.js';
import { ARCHITECTURES, architectureFor } from './how/architectures.js';
import { lessonPage, kitList, rich } from './lesson.js';

const app = document.getElementById('app');
const $ = (s, el = app) => el.querySelector(s);
const fmt = (s) => esc(s).replace(/`([^`]+)`/g, '<code>$1</code>');
let storage = null;
try { storage = window.localStorage; } catch { /* storage is blocked, so progress lasts until the tab closes */ }
const store = new Store(ALL.map((l) => l.id), storage, LESSONS.map((l) => l.id));
let cleanup = null;
const toLoad = []; // labs finished since the ship was last on screen

const GROUPS = [...TRACKS, { id: 'incident', name: 'Incidents', labs: incidents }];
const count = (labs) => labs.filter((l) => store.isDone(l.id)).length;

// One path for everyone: a lesson, then its lab, and the incidents at the end. Whoever has done a lab does not need its lesson.
const STEPS = [...PATH, ...incidents.map((l) => ({ kind: 'lab', id: l.id, title: l.title }))];
const passed = (s) => store.isDone(s.id) || (s.kind === 'learn' && (store.learned(s.id) || (s.id === 'start-incident' ? count(incidents) > 0 : START.some((l) => l.id === s.id) && count(ALL) > 0)));
const link = (s) => ({ ...s, href: `#/${s.kind}/${s.id}`, label: `${s.kind === 'learn' ? 'Learn' : incidents.some((l) => l.id === s.id) ? 'Incident' : 'Practise'}: ${s.title}` });
function nextStep(after) {
  const i = after ? STEPS.findIndex((s) => s.id === after.id && s.kind === after.kind) : -1;
  // A lesson leads to its own lab, also when that lab was done before.
  if (after?.kind === 'learn' && STEPS[i + 1]?.id === after.id) return link(STEPS[i + 1]);
  const s = [...STEPS.slice(i + 1), ...STEPS.slice(0, Math.max(i, 0))].find((x) => !passed(x));
  return s ? link(s) : { href: '#/', label: 'Back to all topics' };
}

// ---- home -------------------------------------------------------------------------------------

const learnLink = (l) => `<a href="#/learn/${l.id}" data-testid="lesson-link-${l.id}" class="${store.learned(l.id) ? 'done' : ''}" aria-label="Learn: ${esc(l.title)}${store.learned(l.id) ? ', done' : ''}">Learn</a>`;
function row(l) {
  const lesson = lessonFor(l.id);
  const done = store.isDone(l.id);
  return `<li><div><b>${esc(lesson.title)}</b><span>${l.level}, ${lesson.minutes} + ${l.minutes} min. Lab: ${esc(l.title)}</span></div>${learnLink(lesson)}<a href="#/lab/${l.id}" data-testid="lab-link-${l.id}" class="${done ? 'done' : ''}" aria-label="Practise: ${esc(l.title)}${done ? ', done' : ''}">${!done && store.session(l.id).length ? 'Continue' : 'Practise'}</a></li>`;
}

// What the visitor chose on the home page. It lasts until the page is reloaded.
let level = '';
const folds = new Map();
const LEVELS = [['', 'All levels'], ['beginner', 'Beginner'], ['intermediate', 'Intermediate'], ['advanced', 'Advanced']];

const incident = (i) => { const m = /^(SEV-\d)\. (.*?[.?])(\s|$)/.exec(i.pager); return `<li><a href="#/lab/${i.id}" data-testid="lab-link-${i.id}" class="${store.isDone(i.id) ? 'done' : ''}">${topicPic(TRACKS.find((t) => t.name === i.topic).id, store.isDone(i.id) ? 'ok' : 'bad')}<span>${m[1]}, ${esc(i.topic)}, ${i.level}</span><b>${esc(i.title)}</b><p>${fmt(m[2])}</p><i>${store.isDone(i.id) ? 'Resolved' : 'Take the page'}</i></a></li>`; };
const levels = () => `<div class="levels" role="group" aria-label="Show">${LEVELS.map(([v, t]) => `<button data-level="${v}" aria-pressed="${v === level}" data-testid="level-${v || 'all'}">${t}</button>`).join('')}</div>`;
const openFirst = (list) => [...list.filter((i) => !store.isDone(i.id)), ...list.filter((i) => store.isDone(i.id))];
const ABOUT_INCIDENTS = 'Something is down. You get the page, the terminal and no instructions. Any fix that works counts. First time? <a href="#/learn/start-incident">Learn how to work an incident</a>.';

// Folded topics. Only the one with the next step is open, or everything that matches the chosen level.
function topics(next) {
  const fits = (l) => !level || l.level === level;
  const fold = (id, name, blurb, tally, here, body) => `<details class="topic t-${id}" data-topic="${id}" ${folds.get(id) ?? (level ? true : here) ? 'open' : ''}><summary data-testid="topic-${id}">${topicPic(id)}<h3>${esc(name)}</h3><span>${esc(blurb)}</span><em>${tally}</em></summary>${body}</details>`;
  const basics = level && level !== 'beginner' ? '' : fold('start', 'Start here', 'What DevOps is, your first commands, and how to work an incident', `${START.filter((l) => store.learned(l.id)).length} of ${START.length}`, START.some((l) => l.id === next.id),
    `<ul class="labs">${START.map((l) => `<li><div><b>${esc(l.title)}</b><span>${rich(l.goal)}</span></div>${learnLink(l)}</li>`).join('')}</ul>`);
  const tracks = TRACKS.map((t) => {
    const labs = t.labs.filter(fits);
    if (!labs.length) return '';
    const watch = SCENES.filter((x) => x.track === t.id).map((x) => `<a href="#/how/${x.id}" data-testid="topic-how-${x.id}">${esc(x.title)}</a>`).join('');
    return fold(t.id, t.name, t.blurb, `${count(labs)} of ${labs.length}`, t.labs.some((l) => l.id === next.id), `<p class="see"><b>Watch how it works:</b> ${watch}</p><ul class="labs">${labs.map(row).join('')}</ul>`);
  }).join('');
  const shown = openFirst(incidents.filter(fits)).slice(0, 3);
  return `<section class="wrap topics"><header><h2>Topics</h2>${levels()}</header>${basics}${tracks}</section>
    <section class="night" id="incidents"><div class="wrap"><header><h2>Incidents</h2><p>${ABOUT_INCIDENTS}</p></header>
      ${shown.length ? `<ul class="incs">${shown.map(incident).join('')}</ul>` : '<p>There are no incidents at this level.</p>'}<p class="actions"><a class="btn" href="#/incidents" data-testid="home-all-incidents-link">See all ${incidents.length} incidents</a></p></div></section>`;
}

function home() {
  const done = count(ALL);
  const next = nextStep();
  const begun = done || Object.keys(store.data.lessons).length;
  const loading = toLoad.splice(0).filter((id) => store.isDone(id));
  document.title = 'DevOps by Doing: hands-on practice';
  app.innerHTML = `<section class="hero"><div class="wrap">
      <div class="lead"><h1>Learn DevOps with your hands on the keyboard</h1>
      <p>Break it here, not in production. Watch how things work, read a short lesson, then practise in a lab. Already experienced? Go straight to a broken cluster and fix it.</p>
      <p class="actions">${next.id ? `<a class="btn" href="${next.href}" data-testid="home-start-link">${begun ? esc(next.label) : 'Start learning from zero'}</a>` : ''}<a class="btn ghost" href="#incidents" data-jump="incidents" data-testid="home-incidents-link">Try an incident</a></p></div>
      ${drawShip(GROUPS, (id) => store.isDone(id), loading)}
      <p class="under">Every container is a lab. The dock fills as you finish them: <b>${done} of ${ALL.length}</b> done.</p>
    </div></section>
    ${drawShop()}
    <div id="topics"></div>
    <section class="wrap more"><a href="#/how" data-testid="home-how-link"><h3>Simulations</h3><p>Choose what goes wrong, guess how it ends, and watch what happens.</p></a>
      <a href="#/architectures" data-testid="home-architectures-link"><h3>Architectures</h3><p>Whole systems: how servers, networks, databases and pipelines work as one.</p></a>
      <a href="#/lab/sandbox" data-testid="home-sandbox-link"><h3>Open sandbox</h3><p>Every tool in one world, with no goals. Break whatever you like.</p></a>
      <a href="#/reference" data-testid="home-reference-link"><h3>Reference</h3><p>What the words mean, and the commands worth remembering.</p></a></section>`;
  const stops = [runShip($('.ship'), $('.under'), loading), runShop($('.shop'))];
  cleanup = () => stops.forEach((stop) => stop());
  $('[data-jump]').onclick = (e) => { e.preventDefault(); document.getElementById('incidents').scrollIntoView(); };
  const box = $('#topics');
  box.innerHTML = topics(next);
  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-level]');
    if (!b) return;
    level = b.dataset.level;
    folds.clear();
    box.innerHTML = topics(next);
    // The buttons were drawn again, so give the focus back.
    box.querySelector(`[data-level="${level}"]`).focus();
  });
  box.addEventListener('click', (e) => { const d = e.target.closest('summary')?.parentElement; if (d) folds.set(d.dataset.topic, !d.open); });
}

// ---- incidents ----------------------------------------------------------------------------------

function incidentsPage() {
  document.title = 'Incidents - DevOps by Doing';
  const draw = () => {
    const found = openFirst(incidents.filter((i) => !level || i.level === level));
    app.innerHTML = `<section class="night whole"><div class="wrap"><header><h1>Incidents</h1><p>${ABOUT_INCIDENTS}</p></header>
      <p class="tally"><b>${count(incidents)} of ${incidents.length}</b> resolved.</p>${levels()}
      ${found.length ? `<ul class="incs">${found.map(incident).join('')}</ul>` : '<p>There are no incidents at this level.</p>'}</div></section>`;
  };
  const choose = (e) => {
    const b = e.target.closest('[data-level]');
    if (!b) return;
    level = b.dataset.level;
    folds.clear();
    draw();
    $(`[data-level="${level}"]`).focus();
  };
  draw();
  app.addEventListener('click', choose);
  cleanup = () => app.removeEventListener('click', choose);
}

// ---- simulations --------------------------------------------------------------------------------

const sceneList = () => `<ul class="scenes">${SCENES.map((s) => `<li class="t-${s.track}"><a href="#/how/${s.id}" data-testid="how-link-${s.id}">${pic(s.cover)}<div><b>${esc(s.title)}</b><span>${esc(s.goal)}</span></div></a></li>`).join('')}</ul>`;

function scenes() {
  document.title = 'Simulations - DevOps by Doing';
  app.innerHTML = `<section class="wrap page wider"><h1>See how it works</h1><p>Choose what happens, guess how it ends, and watch it step by step.</p>${sceneList()}</section>`;
}

function scene(id) {
  const s = sceneFor(id);
  const other = SCENES[(SCENES.indexOf(s) + 1) % SCENES.length];
  const links = `<a class="btn" href="#/learn/${s.lessons[0]}" data-testid="how-lesson-link">Learn: ${esc(lessonFor(s.lessons[0]).title)}</a><a class="btn ghost" href="#/lab/${s.lessons[0]}">Practise: ${esc(byId(s.lessons[0]).title)}</a><a class="btn ghost" href="#/how/${other.id}">Next simulation: ${esc(other.title)}</a>`;
  return scenePage(app, s, { links });
}

// ---- architectures ------------------------------------------------------------------------------

function architectures() {
  document.title = 'Architectures - DevOps by Doing';
  app.innerHTML = `<section class="wrap page wider"><h1>How the pieces work together</h1><p>You know the tools one by one. Here you see whole systems, from one server to a complete delivery chain. Let something break, and see which piece saves you.</p>
    <ul class="scenes">${ARCHITECTURES.map((s) => `<li class="t-${s.track}"><a href="#/architectures/${s.id}" data-testid="architecture-link-${s.id}">${pic(s.cover, s.shows)}<div><b>${esc(s.title)}</b><span>${esc(s.goal)}</span></div></a></li>`).join('')}</ul></section>`;
}

function architecture(id) {
  const s = architectureFor(id);
  const next = ARCHITECTURES[(ARCHITECTURES.indexOf(s) + 1) % ARCHITECTURES.length];
  // Some places only exist with some choices, so take the names from all of them.
  const names = s.choices[0].options.reduce((all, [v]) => ({ ...placesOf(s, { ...Object.fromEntries(s.choices.map((c) => [c.id, c.options[0][0]])), [s.choices[0].id]: v }), ...all }), {});
  const list = (title, items) => `<div><h3>${title}</h3><ul>${items.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`;
  const extra = `<section class="after"><h2>What each piece does</h2><p>You can also select a piece in the picture.</p><ul class="pieces">${Object.entries(s.pieces).map(([k, [does, without, paid, code, lesson]]) => `<li id="piece-${k}" tabindex="-1" data-testid="piece-${k}"><h3>${esc(names[k][0])}</h3><p>${esc(does)}</p><dl><dt>Without it</dt><dd>${esc(without)}</dd><dt>You pay</dt><dd>${esc(paid)}</dd><dt>In code</dt><dd><code>${esc(code)}</code></dd></dl><a href="#/learn/${lesson}">Learn: ${esc(lessonFor(lesson).title)}</a></li>`).join('')}</ul></section>
    <section class="after fits">${list('A good choice for', s.yes)}${list('Think twice', s.no)}</section>`;
  const links = `<a class="btn" href="#/lab/${s.lessons[0]}" data-testid="architecture-lab-link">Practise: ${esc(byId(s.lessons[0]).title)}</a>${s.lessons.slice(1).map((l) => `<a class="btn ghost" href="#/lab/${l}">Practise: ${esc(byId(l).title)}</a>`).join('')}<a class="btn ghost" href="#/architectures/${next.id}">Next: ${esc(next.title)}</a>`;
  const onPlace = (place) => { const card = document.getElementById(`piece-${place}`); if (!card) return; card.scrollIntoView({ block: 'center' }); card.focus({ preventScroll: true }); };
  return scenePage(app, s, { links, extra, onPlace, crumb: ['#/architectures', 'Architectures'] });
}

// ---- lab workspace ----------------------------------------------------------------------------

function labPage(id) {
  const lab = byId(id);
  if (!lab) { location.hash = '#/'; return; }
  const isInc = lab.track === 'incident';
  const p = id === 'sandbox' ? { step: 0, hints: 0, done: 0, started: 0 } : store.lab(id);
  let w;
  let acts = [];
  let step = 0;
  let best = 0;
  let shown = {};
  let hintN = 0;
  let resolved = false;
  let view = viewsFor(lab)[0];
  let editing = null;
  let painted = 0;
  let opened = Date.now();
  let took = 0;
  const isBox = id === 'sandbox';
  const teach = lessonFor(isInc ? 'start-incident' : id);
  document.title = `${lab.title} - DevOps by Doing`;

  const bar = (name, way, label) => `<div class="divide" role="separator" tabindex="0" aria-orientation="${way}" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="50" title="Drag to resize. Double-click to reset." data-divide="${name}" data-testid="lab-divider-${name}"></div>`;
  app.innerHTML = `<div class="work ${isInc ? 'inc' : ''}">
    <aside class="brief" tabindex="0" aria-label="Instructions"><p class="crumb"><a href="#/">Learn</a> / ${isInc ? `Incident, ${esc(lab.topic)}` : lab.track === 'sandbox' ? 'Sandbox' : esc(TRACKS.find((t) => t.id === lab.track).name)}</p><h1>${esc(lab.title)}</h1>${teach ? `<p class="teach">${store.learned(teach.id) ? 'Need a reminder?' : 'New to this?'} <a href="#/learn/${teach.id}" data-testid="lab-lesson-link">Read the lesson: ${esc(teach.title)}</a></p>` : ''}<div id="guide"></div>${!isInc && !isBox ? `<details class="kitbox" ${matchMedia('(min-width: 900px)').matches ? 'open' : ''}><summary data-testid="lab-kit-toggle">Commands you need</summary><p class="quiet">Click one to put it in the terminal. Then replace the words in CAPITALS.</p>${kitList(id, true)}</details>` : ''}</aside>
    ${bar('left', 'vertical', 'Width of the instructions')}
    <section class="desk"><div class="panel"><div class="tabs" role="tablist">${viewsFor(lab).map((v) => `<button role="tab" data-view="${v}" data-testid="view-tab-${v}">${viewName(v)}</button>`).join('')}<button role="tab" data-view="editor" data-testid="view-tab-editor">Files and editor</button></div><div class="view" id="view" tabindex="0" role="tabpanel"></div></div>
      ${bar('top', 'horizontal', 'Height of the panel above the terminal')}
      <div class="term" id="term"><div class="bar2"><span>Simulated terminal</span><button id="undo" data-testid="terminal-undo-button">Undo last command</button><button id="reset" data-testid="terminal-reset-button">Reset</button></div>
        <p class="task" aria-hidden="true"></p><div class="t-scroll"><div class="t-out" role="log" aria-live="polite"></div><label class="t-in"><span class="t-prompt"></span><textarea rows="1" spellcheck="false" autocomplete="off" autocapitalize="off" autocorrect="off" aria-label="Terminal input. Press Escape to leave." enterkeyhint="go" data-testid="terminal-input"></textarea></label></div><div class="keys" role="group" aria-label="Extra keys">${[['Tab', 'Tab'], ['ArrowUp', 'Up'], ['ArrowDown', 'Down'], ...['|', '/', '-', '~', '$', '"', "'", '>', '*'].map((k) => [k, k])].map(([k, t]) => `<button data-key="${esc(k)}">${esc(t)}</button>`).join('')}<button class="go" data-key="Enter" data-testid="terminal-run-button">Run</button></div></div></section></div>`;

  const term = new Terminal($('#term'), (line) => run(line));
  // The last line of the terminal stays in sight while its size changes.
  const resized = (change) => { const t = term.box; const end = t.scrollHeight - t.scrollTop - t.clientHeight < 8; change(); if (end) t.scrollTop = t.scrollHeight; };
  app.querySelectorAll('[data-divide]').forEach((b) => divider(b, { name: b.dataset.divide, resized }));

  $('.brief').addEventListener('click', (e) => { const b = e.target.closest('[data-kit]'); if (b) { term.offer(b.dataset.kit); play('click'); } });

  // Rebuilds the world by replaying actions, which is how resume and undo work.
  function rebuild(list, quiet) {
    w = createWorld(lab);
    w.history = [];
    acts = [];
    step = 0;
    resolved = false;
    painted = 0;
    term.world = w;
    term.clear();
    term.print(id === 'sandbox' ? 'Type help to see what is available.' : 'Type help for the command list. Tab completes.', 'dim');
    advance(quiet);
    for (const a of list) perform(a, true);
    term.refresh();
    paint();
  }

  function advance(quiet) {
    if (isInc) { const was = resolved; resolved = lab.goals.every((g) => g.check(w)); if (resolved && !was && !quiet) { took = Date.now() - opened; finish(); return 'win'; } return null; }
    if (isBox) { const was = resolved; const b = BREAKS[w.broken]; resolved = !!b && b.check(w); return resolved && !was && !quiet ? 'win' : null; }
    const from = step;
    while (step < lab.steps.length && lab.steps[step].check(w)) step++;
    if (step > from && !quiet) { hintN = 0; if (step === lab.steps.length) finish(); }
    best = Math.max(best, step);
    return step === from || quiet ? null : step === lab.steps.length ? 'win' : 'step';
  }

  function finish() {
    if (!p.done) { p.done = Date.now(); toLoad.push(id); }
    store.save();
  }

  function perform(a, quiet) {
    if (typeof a === 'string' && a.startsWith('drydock-break ')) { resolved = false; shown = {}; hintN = 0; term.print('Something just broke.', 'alarm'); }
    else if (typeof a === 'string') { term.echo(a); w.history.push(a); }
    else term.print(`Saved ${a.edit}`, 'dim');
    if (typeof a === 'string' && !a.trim()) return;
    let r;
    try { r = act(w, a); } catch (e) {
      if (e.name === 'Error' && e.code != null) r = { out: '', err: e.message, code: 1 };
      else { console.error(e); r = { out: '', err: 'The simulator hit an internal error. Use Undo to step back.', code: 1 }; }
    }
    if (w.clear) term.clear();
    term.print(r.out);
    term.print(r.err, r.code ? 'err' : 'note');
    acts.push(a);
    const event = advance(quiet);
    if (!quiet) {
      play(event ?? (r.code ? 'error' : 'run'));
      if (r.code) { const t = $('.t-in'); t.classList.remove('bad'); void t.offsetWidth; t.classList.add('bad'); }
    }
    if (w.edit && !quiet) openFile(w.edit);
  }

  function run(a) {
    if (acts.length >= LIMITS.actions) { term.print('This session has reached its limit. Use Reset to start fresh.', 'err'); return; }
    if (!p.started) p.started = Date.now();
    perform(a, false);
    persist();
    term.refresh();
    paint();
    term.box.scrollTop = term.box.scrollHeight;
    term.reveal();
  }

  function persist() { if (id !== 'sandbox') { p.step = step; } store.setSession(id, acts); }

  function openFile(e) { editing = { path: e.path, root: e.root, after: e.after, text: w.fs.get(e.path)?.c ?? '' }; view = 'editor'; paint(); $('#code')?.focus(); }

  function paint() {
    app.querySelectorAll('.tabs button').forEach((b) => { const on = b.dataset.view === view; b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; });
    if (view !== 'editor') drawView(view, w, $('#view'));
    else editor();
    guide();
    $('#undo').disabled = !acts.length;
  }

  function editor() {
    const el = $('#view');
    if (editing) {
      if (el.dataset.path === editing.path && $('#code', el)) return;
      el.dataset.path = editing.path;
      el.innerHTML = `<div class="ed"><p class="mono">${esc(editing.path)}${editing.root ? ' (as root)' : ''}</p><div class="lined"><pre id="nums" aria-hidden="true"></pre><textarea id="code" wrap="off" spellcheck="false" autocapitalize="off" aria-label="File contents. Press Escape, then Tab, to leave." data-testid="editor-input"></textarea></div><p class="actions"><button class="btn" id="save" data-testid="editor-save-button">${editing.after ? 'Save and apply' : 'Save'}</button><button class="btn ghost" id="cancel" data-testid="editor-cancel-button">Close without saving</button></p></div>`;
      const code = $('#code', el);
      code.value = editing.text;
      // Error messages name a line, so the lines have numbers.
      const nums = $('#nums', el);
      const number = () => { const n = code.value.split('\n').length; if (nums.dataset.n !== String(n)) { nums.dataset.n = n; nums.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); } nums.scrollTop = code.scrollTop; };
      code.oninput = number;
      code.onscroll = number;
      number();
      let trap = true;
      const save = () => { const a = { edit: editing.path, content: code.value, ...(editing.root ? { root: true } : {}), ...(editing.after ? { after: editing.after } : {}) }; if (a.content && !a.content.endsWith('\n')) a.content += '\n'; if (a.content.length > LIMITS.text) { term.print('That file is too large to save here.', 'err'); return; } editing = null; view = viewsFor(lab)[0]; run(a); term.input.focus(); };
      code.onkeydown = (e) => {
        if (e.key === 'Tab' && trap && !e.shiftKey) { e.preventDefault(); code.setRangeText('  ', code.selectionStart, code.selectionEnd, 'end'); number(); }
        else if (e.key === 'Escape') trap = false;
        else if ((e.ctrlKey || e.metaKey) && e.key === 's') { e.preventDefault(); save(); }
        else trap = true;
      };
      $('#save', el).onclick = save;
      $('#cancel', el).onclick = () => { editing = null; view = viewsFor(lab)[0]; paint(); term.input.focus(); };
      return;
    }
    delete el.dataset.path;
    const files = Object.keys(w.fs.nodes).filter((f) => w.fs.get(f).t === 'f' && !/\/\.git\/|node_modules|^\/etc\/(hostname|os-release)|tfstate|lock/.test(f) && w.fs.get(f).s == null && /^\/(home|etc|srv)/.test(f)).sort();
    el.innerHTML = `<p>Open a file, or type <code>edit path/to/file</code> in the terminal to create one.</p><ul class="pick">${files.map((f) => `<li><button data-file="${esc(f)}">${esc(f.replace('/home/dev/', '~/'))}</button></li>`).join('')}</ul>`;
    el.querySelectorAll('[data-file]').forEach((b) => { b.onclick = () => openFile({ path: b.dataset.file, root: !w.fs.can(b.dataset.file, 2) }); });
  }

  const solution = (list) => `<div class="sol"><h4>One way to do it</h4>${list.map((a) => (typeof a === 'string' ? `<pre>${esc(a)}</pre>` : `<p class="mono">${esc(a.edit.replace('/home/dev/', '~/'))}</p><pre>${esc(a.content)}</pre>`)).join('')}<button class="btn small" id="doit" data-testid="lab-run-solution-button">Run it for me</button></div>`;

  const clock = (ms) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  const loaded = `<svg class="loaded t-${lab.track}" viewBox="0 0 200 92" aria-hidden="true"><path class="deck" d="M0 82h200v10H0z"/><g><path class="cable" d="M100 -90V34M100 34L58 50M100 34L142 50"/><rect x="50" y="50" width="100" height="32"/><path class="ribs" d="M62 56v20M74 56v20M86 56v20M98 56v20M110 56v20M122 56v20M134 56v20"/></g></svg>`;

  function sandboxGuide(g) {
    const b = BREAKS[w.broken];
    const pop = resolved && painted !== -1 - w.broken ? 'pop' : '';
    painted = resolved ? -1 - w.broken : 0;
    g.innerHTML = `${lab.intro.map((t) => `<p>${fmt(t)}</p>`).join('')}${b ? `<p class="pager">${fmt(b.text)}</p><ul class="goals"><li class="${resolved ? 'ok' : ''}">${fmt(b.goal)}</li></ul>${resolved ? `<div class="win ${pop}" role="status"><h2>Fixed</h2><p>You found it.</p></div>` : ''}${!resolved && hintN ? `<p class="hint">${fmt(b.hint)}</p>` : ''}${!resolved && shown.sol ? solution(b.fix) : ''}` : '<p>Want practice without a script? Let Drydock break something, then find out what.</p>'}
      <p class="actions">${b && !resolved ? `${hintN ? '' : '<button class="btn ghost small" id="hint" data-testid="lab-hint-button">Hint</button>'}${shown.sol ? '' : '<button class="btn ghost small" id="sol" data-testid="lab-solution-button">Show the fix</button>'}` : `<button class="btn" id="break" data-testid="sandbox-break-button">Break something${b ? ' else' : ''}</button>`}</p>`;
    const go = $('#break', g);
    if (go) go.onclick = () => { const left = BREAKS.map((_, i) => i).filter((i) => i !== w.broken); const n = left[Math.floor(Math.random() * left.length)]; w.nest = null; w.pending = null; editing = null; view = BREAKS[n].view; run(`drydock-break ${n}`); play('alarm'); term.input.focus(); };
  }

  function guide() {
    const g = $('#guide');
    const nx = nextStep({ kind: 'lab', id });
    const skip = nx.kind === 'learn' && byId(nx.id) ? `<a href="#/lab/${nx.id}" data-testid="lab-skip-link">Skip the lesson, go to the lab</a>` : '';
    const after = `<p class="actions"><a class="btn" href="${nx.href}" data-testid="lab-next-link">${esc(nx.label)}</a>${skip}</p>`;
    const moved = painted < step + Number(resolved);
    if (isBox) sandboxGuide(g);
    else if (isInc) {
      g.innerHTML = `<p class="clock" id="clock"></p><p class="pager">${fmt(lab.pager)}</p><h2>Resolved when</h2><ul class="goals">${lab.goals.map((x) => { const ok = x.check(w); return `<li class="${ok ? 'ok' : ''}">${fmt(x.text)}<span class="sr">${ok ? ' (met)' : ' (not met)'}</span></li>`; }).join('')}</ul>
        ${resolved ? `<div class="win ${moved ? 'pop' : ''}" role="status">${loaded}<h2>Resolved</h2><p>${fmt(lab.debrief)}</p>${after}</div>` : ''}
        ${lab.hints.slice(0, hintN).map((h) => `<p class="hint">${fmt(h)}</p>`).join('')}${shown.sol ? solution(lab.solve) : ''}
        ${resolved ? '' : `<p class="actions">${hintN < lab.hints.length ? `<button class="btn ghost small" id="hint" data-testid="lab-hint-button">Hint ${hintN + 1} of ${lab.hints.length}</button>` : shown.sol ? '' : '<button class="btn ghost small" id="sol" data-testid="lab-solution-button">Show the fix</button>'}</p>`}`;
    } else {
      const s = lab.steps[step];
      g.innerHTML = `${lab.intro.map((t) => `<p>${fmt(t)}</p>`).join('')}<ol class="steps">${lab.steps.slice(0, step + 1).map((x, i) => (i < step
        ? `<li class="ok ${moved && i === step - 1 ? 'stamp' : ''}"><p>${fmt(x.do)}</p><p class="noteb">${fmt(x.note)}</p></li>`
        : `<li class="now ${moved && step ? 'slide' : ''}"><p>${fmt(x.do)}</p>${x.shape ? `<div class="shape" data-testid="lab-shape"><p>The pattern. Replace the words in capitals.</p><pre tabindex="0">${esc(x.shape)}</pre></div>` : ''}${hintN ? `<p class="hint">${fmt(x.hint)}</p>` : ''}${shown.sol === i ? solution(x.solve) : ''}<p class="actions">${hintN ? '' : '<button class="btn ghost small" id="hint" data-testid="lab-hint-button">Hint</button>'}${shown.sol === i ? '' : '<button class="btn ghost small" id="sol" data-testid="lab-solution-button">Show a solution</button>'}</p></li>`)).join('')}</ol>
        ${lab.steps.length && s ? `<p class="quiet">Step ${step + 1} of ${lab.steps.length}</p>` : ''}${lab.steps.length && !s ? `<div class="win ${moved ? 'pop' : ''}" role="status">${loaded}<h2>Lab complete</h2><p>Keep exploring here if you like, or move on.</p>${after}</div>` : ''}`;
    }
    $('.task').innerHTML = isBox ? (w.broken != null && !resolved ? fmt(BREAKS[w.broken].text) : '') : isInc ? (resolved ? 'Resolved' : fmt(lab.goals.find((x) => !x.check(w))?.text ?? '')) : step < lab.steps.length ? fmt(lab.steps[step].do) : 'Lab complete';
    if (!isBox) painted = step + Number(resolved);
    tick();
    const h = $('#hint', g);
    if (h) h.onclick = () => { hintN++; p.hints++; store.save(); guide(); };
    const so = $('#sol', g);
    if (so) so.onclick = () => { shown.sol = isInc || isBox ? true : step; guide(); };
    const d = $('#doit', g);
    if (d) d.onclick = () => { const list = isBox ? BREAKS[w.broken].fix : isInc ? lab.solve : lab.steps[step].solve; editing = null; if (view === 'editor') view = viewsFor(lab)[0]; for (const a of list) run(a); };
    const now = $('.now, .win', g);
    if (now && now.dataset.seen == null && step + Number(resolved) > (guide.last ?? 0)) { $('.brief').scrollTo({ top: now.offsetTop - 40 }); guide.last = step + Number(resolved); }
  }

  function tick() { const c = $('#clock'); if (c) c.textContent = resolved ? (took ? `Resolved in ${clock(took)}` : 'Resolved') : `Open for ${clock(Date.now() - opened)}`; }
  const timer = isInc ? setInterval(tick, 1000) : null;
  $('#view').addEventListener('click', (e) => {
    const s = e.target.closest('[data-traffic]');
    if (s) { sendTraffic(s, w, $('#view')); return; }
    const c = e.target.closest('[data-cmd]');
    if (c) { play('click'); term.offer(c.dataset.cmd); }
  });
  $('#view').addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.commit')) { e.preventDefault(); term.offer(e.target.dataset.cmd); } });
  $('.tabs').onclick = (e) => { const v = e.target.dataset?.view; if (v) { view = v; paint(); } };
  $('.tabs').onkeydown = (e) => { if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return; const b = [...app.querySelectorAll('.tabs button')]; const i = (b.findIndex((x) => x.dataset.view === view) + (e.key === 'ArrowRight' ? 1 : b.length - 1)) % b.length; view = b[i].dataset.view; paint(); b[i].focus(); };
  $('#undo').onclick = () => { const l = acts.slice(0, -1); editing = null; rebuild(l, true); persist(); term.input.focus(); };
  let armed = null;
  $('#reset').onclick = (e) => {
    const b = e.currentTarget;
    if (!armed && acts.length) { b.textContent = 'Click again to reset'; armed = setTimeout(() => { armed = null; b.textContent = 'Reset'; }, 3000); return; }
    clearTimeout(armed); armed = null; b.textContent = 'Reset'; editing = null; hintN = 0; shown = {}; guide.last = 0; opened = Date.now(); took = 0; rebuild([], true); persist(); term.input.focus();
  };
  rebuild(store.session(id), true);
  if (isInc && !resolved) play('alarm');
  if (matchMedia('(min-width: 900px)').matches) term.input.focus({ preventScroll: true });
  document.body.classList.add('app');
  cleanup = () => { clearTimeout(armed); clearInterval(timer); document.body.classList.remove('app'); };
}

// ---- reference and progress ---------------------------------------------------------------------

function reference() {
  document.title = 'Reference - DevOps by Doing';
  app.innerHTML = `<section class="wrap page"><h1>Reference</h1><p>Words and commands. Look for the question you have, not only for the command.</p><label class="search">Search<input id="q" type="search" autocomplete="off" data-testid="reference-search-input"></label><div id="hits" aria-live="polite"></div></section>`;
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hit = REFERENCE.filter((r) => q.every((x) => r.join(' ').toLowerCase().includes(x)));
    const tools = [...new Set(hit.map((r) => r[0]))];
    const words = WORDS.filter((x) => q.every((y) => `${x[0]} ${x[1]}`.toLowerCase().includes(y)));
    $('#hits').innerHTML = (words.length ? `<h2>Words</h2><dl class="ref words">${words.map((x) => `<div><dt>${esc(x[0])}</dt><dd>${rich(x[1])} <a href="#/learn/${x[2]}" aria-label="Lesson about ${esc(x[0])}">Lesson</a></dd></div>`).join('')}</dl>` : '') + tools.map((t) => `<h2>${esc(t)}</h2><dl class="ref">${hit.filter((r) => r[0] === t).map((r) => `<div><dt><code>${esc(r[1])}</code></dt><dd>${esc(r[2])}</dd></div>`).join('')}</dl>`).join('') || (words.length ? '' : '<p>Nothing matches. Try a shorter word, such as "logs" or "undo".</p>');
  };
  $('#q').oninput = draw;
  draw();
}

// Every lesson and every lab is a container. It is full when it is done.
const YARD = 'Every container is a lesson or a lab. Choose one to open it.';
function yard() {
  const box = (kind, l, done) => `<a href="#/${kind}/${l.id}" class="${done ? 'done' : ''}" data-info="${esc(l.title)}${done ? ', done' : ''}" aria-label="${kind === 'learn' ? 'Lesson' : 'Lab'}: ${esc(l.title)}${done ? ', done' : ''}"></a>`;
  const line = (name, all) => (all.length ? `<div><span>${name}</span><p>${all.join('')}</p></div>` : '');
  return [{ id: 'start', name: 'Start here', labs: [] }, ...GROUPS].map((g) => {
    const lessons = LESSONS.filter((l) => (trackOf(l.id)?.id ?? 'start') === g.id);
    const n = lessons.filter((l) => store.learned(l.id)).length + count(g.labs);
    return `<li class="t-${g.id}">${topicPic(g.id)}<h2>${esc(g.name)}<small>${n} of ${lessons.length + g.labs.length}</small></h2><div class="rows2">${line('Learn', lessons.map((l) => box('learn', l, store.learned(l.id))))}${line('Practise', g.labs.map((l) => box('lab', l, store.isDone(l.id))))}</div></li>`;
  }).join('');
}

function progress(msg = '') {
  const learned = Object.keys(store.data.lessons).length;
  document.title = 'Your progress - DevOps by Doing';
  app.innerHTML = `<section class="wrap page"><h1>Your progress</h1><p>Progress is stored in this browser only. Export it to move to another machine or to keep a copy.</p>${store.saved || !(learned + Object.keys(store.data.labs).length) ? '' : '<p class="err">This browser is not letting the site save. Export your progress before you close the tab.</p>'}
    <ul class="sizes big">${[['Learned', learned, LESSONS.length], ['Labs done', count(ALL), ALL.length]].map(([t, n, all]) => `<li><span>${t}</span><b>${n} of ${all}</b><span class="bar"><i data-w="${Math.round((n / all) * 100)}"></i></span></li>`).join('')}</ul>
    <p class="yard-info" id="info" aria-hidden="true">${YARD}</p><ul class="yard">${yard()}</ul>
    <p class="actions"><button class="btn" id="exp" data-testid="progress-export-button">Export</button><label class="btn ghost">Import<input class="sr" type="file" id="imp" accept="application/json,.json" data-testid="progress-import-input"></label><button class="btn ghost" id="wipe" data-testid="progress-clear-button">Clear everything</button></p><p id="msg" role="status">${esc(msg)}</p></section>`;
  app.querySelectorAll('[data-w]').forEach((x) => { x.style.width = `${x.dataset.w}%`; });
  $('#exp').onclick = () => { const u = URL.createObjectURL(new Blob([serialize(store.data)], { type: 'application/json' })); const a = document.createElement('a'); a.href = u; a.download = 'devops-by-doing-progress.json'; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); $('#msg').textContent = 'Exported to your downloads.'; };
  $('#imp').onchange = async (e) => { const f = e.target.files[0]; if (!f) return; const d = f.size > LIMITS.bytes ? null : deserialize(await f.text().catch(() => ''), store.known, store.lessons); if (!d) { $('#msg').textContent = 'That is not a progress file from this site. Nothing was changed.'; return; } store.replace(d); progress(`Imported. ${Object.keys(d.lessons).length} lessons and ${count(ALL)} labs are done.`); };
  const tell = (e) => { $('#info').textContent = e.target.closest('[data-info]')?.dataset.info ?? YARD; };
  $('.yard').onpointerover = tell;
  $('.yard').addEventListener('focusin', tell);
  let sure = false;
  $('#wipe').onclick = (e) => { if (!sure) { sure = true; e.currentTarget.textContent = 'Click again to clear'; return; } store.replace(empty()); progress('Everything was cleared.'); };
}

function route() {
  cleanup?.();
  cleanup = null;
  const [, page, id] = location.hash.split('/');
  if (page === 'lab') labPage(id);
  else if (page === 'learn' && lessonFor(id)) cleanup = lessonPage(app, id, { store, next: nextStep, scene: sceneOf(id) });
  else if (page === 'how') { if (sceneFor(id)) cleanup = scene(id); else scenes(); }
  else if (page === 'architectures') { if (architectureFor(id)) cleanup = architecture(id); else architectures(); }
  else if (page === 'incidents') incidentsPage();
  else if (page === 'reference') reference();
  else if (page === 'progress') progress();
  else home();
  document.querySelectorAll('nav a').forEach((a) => { if (a.getAttribute('href') === (location.hash || '#/')) { a.setAttribute('aria-current', 'page'); a.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } else a.removeAttribute('aria-current'); });
  scrollTo(0, 0);
}
liven(app);
addEventListener('hashchange', route);
route();
