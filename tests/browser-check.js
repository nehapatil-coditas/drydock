// Drives the site in a real browser: solves labs by typing, then checks resume, undo, layout and console errors.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { createApp } from '../server/index.js';
import { ALL } from '../public/js/labs/index.js';
import { SCENES } from '../public/js/how/scenes.js';
import { LESSONS } from '../public/js/learn/index.js';

const exe = [process.env.BROWSER_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
if (!exe) { console.error('No Chrome or Edge found. Set BROWSER_PATH.'); process.exit(1); }
const shots = process.env.SHOTS ?? join(tmpdir(), 'drydock-shots');
mkdirSync(shots, { recursive: true });
const PORT = 46232;
const U = `http://localhost:${PORT}/`;
const app = createApp({ port: PORT, log: () => {} });
await new Promise((r) => { app.server.listen(PORT, '127.0.0.1', r); });
const browser = await puppeteer.launch({ executablePath: exe, headless: true });
const problems = [];
const T = (id) => `[data-testid="${id}"]`;

async function open(width, height, scheme = 'light') {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width, height });
  await p.emulateMediaFeatures([{ name: 'prefers-color-scheme', value: scheme }]);
  p.on('console', (m) => { if (m.type() === 'error') problems.push(`${p.url()}: ${m.text()}`); });
  p.on('pageerror', (e) => problems.push(`${p.url()}: ${e.stack ?? e.message}`));
  return p;
}
const type = async (p, s) => { await p.type(T('terminal-input'), s); await p.keyboard.press('Enter'); };
const text = (p, s) => p.$eval(s, (e) => e.textContent);
const overflow = (p) => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const go = async (p, hash) => { await p.goto(U + hash, { waitUntil: 'load' }); await p.evaluate(() => document.fonts.ready); await p.waitForSelector('#app h1', { timeout: 5000 }); };

async function awsAnswers() {
  const p = await open(390, 800);
  await go(p, '#/lab/aws-ec2');
  for (const c of ['aws ec2 describe-instances', 'aws ec2 describe-instances --query "Reservations[].Instances[].[InstanceId,InstanceType]" --output table']) await type(p, c);
  const wide = await p.$$eval('.t-out .wide', (l) => l.map((e) => [getComputedStyle(e).whiteSpaceCollapse + getComputedStyle(e).textWrapMode, e.textContent.slice(0, 5)]));
  assert.deepEqual(wide, [['preservenowrap', '{\n   '], ['preservenowrap', '-----']], 'JSON and tables keep their shape on a phone');
  assert.ok(await overflow(p) <= 0, 'and the page itself does not get wider');
  await p.screenshot({ path: join(shots, 'aws-answers-phone.png') });
}

async function solveByTyping() {
  const p = await open(1366, 820);
  await go(p, '#/lab/linux-files');
  for (const c of ['ls', 'cd shop', 'cat config/app.conf']) await type(p, c);
  assert.match(await text(p, '#guide'), /Step 3 of 5/);
  await p.click(T('terminal-undo-button'));
  assert.match(await text(p, '#guide'), /Step 2 of 5/, 'undo steps back');
  await type(p, 'cat config/app.conf');
  await p.reload();
  await p.waitForSelector(T('terminal-input'));
  assert.match(await text(p, '#guide'), /Step 3 of 5/, 'resumes after reload');
  await type(p, 'grep ERROR logs/app.log');
  await type(p, 'mkdir backup && cp config/app.conf backup/');
  await type(p, 'edit config/app.conf');
  await p.waitForSelector(T('editor-input'));
  await p.$eval(T('editor-input'), (e) => { e.value = e.value.replace('debug', 'info'); });
  await p.click(T('editor-save-button'));
  await p.waitForSelector(T('lab-next-link'));
  await p.type(T('terminal-input'), 'cat conf');
  await p.keyboard.press('Tab');
  assert.equal(await p.$eval(T('terminal-input'), (e) => e.value), 'cat config/');
  await go(p, '#/progress');
  assert.match(await text(p, '#app'), /Linux1 of 8/);
}

async function incident() {
  const p = await open(1366, 820);
  await go(p, '#/lab/inc-oom');
  await p.screenshot({ path: join(shots, 'incident.png') });
  for (let i = 0; i < 3; i++) await p.click(T('lab-hint-button'));
  await p.click(T('lab-solution-button'));
  await p.click(T('lab-run-solution-button'));
  await p.waitForSelector('.win');
  await go(p, '#/lab/git-conflict');
  await p.click(T('lab-solution-button'));
  await p.click(T('lab-run-solution-button'));
  await p.click(T('lab-solution-button'));
  await p.click(T('lab-run-solution-button'));
  await p.click(T('view-tab-editor'));
  await p.click(T('view-tab-git'));
  await p.screenshot({ path: join(shots, 'lab.png') });
}

async function everyLab() {
  const p = await open(1366, 820);
  await go(p, '#/lab/aws-ec2');
  await p.click(T('kit-4'));
  assert.equal(await p.$eval(T('terminal-input'), (e) => e.value), 'aws ec2 describe-instances', 'a command from the list goes to the prompt');
  await p.keyboard.press('Enter');
  assert.match(await text(p, '.t-out'), /InstanceId/);
  await p.screenshot({ path: join(shots, 'lab-kit.png') });
  for (const l of [...ALL, { id: 'sandbox' }]) {
    await go(p, `#/lab/${l.id}`);
    for (const t of await p.$$('.tabs button')) { await t.click(); assert.doesNotMatch(await text(p, '#view'), /could not be drawn|undefined|\[object/, `${l.id} view`); }
  }
}

// Reads lessons like a visitor: runs every example, answers wrong and right, then goes on to the lab.
const lessons = (part) => async () => {
  const p = await open(1366, 820);
  const mine = LESSONS.filter((_, i) => i % 2 === part);
  for (const l of mine) {
    await go(p, `#/learn/${l.id}`);
    const tries = l.parts.flatMap((x) => x.tries ?? []);
    for (const [i, t] of tries.entries()) {
      await p.click(T(`lesson-run-${i}`));
      const out = await text(p, `[data-n="${i}"] .t-out`);
      assert.match(out, t.want ?? /no output/, `${l.id}: ${t.cmd}`);
    }
    if (l.view) assert.doesNotMatch(await text(p, 'aside .view'), /could not be drawn|undefined|\[object/, `${l.id} diagram`);
    for (const [i, q] of l.quiz.entries()) for (const j of [(q.right + 1) % q.a.length, q.right]) await p.click(T(`lesson-answer-${i}-${j}`));
    assert.match(await text(p, '#onward'), /Lesson learned/, l.id);
    assert.ok(await p.$eval('.gauge', (e) => e.matches('.is-done') && e.getAttribute('aria-valuenow') === e.getAttribute('aria-valuemax')), `${l.id}: the strip is full`);
    if (['linux-files', 'k8s-service', 'git-first', 'start-devops', 'aws-vpc', 'ci-first'].includes(l.id)) { await p.evaluate(() => scrollTo(0, 500)); await p.screenshot({ path: join(shots, `lesson-${l.id}.png`) }); await p.screenshot({ path: join(shots, `lesson-${l.id}-full.png`), fullPage: true }); }
  }
  await go(p, '#/progress');
  assert.ok((await text(p, '#app')).includes(`Learned${mine.length} of ${LESSONS.length}`));
  assert.equal((await p.$$('.yard a')).length, LESSONS.length + ALL.length, 'every lesson and lab has a container');
  assert.equal((await p.$$('.yard a.done')).length, mine.length);
  await p.hover('.yard a.done');
  assert.match(await text(p, '#info'), /, done$/);
  if (part) return;
  await go(p, '#/learn/linux-files');
  await p.click(T('lesson-command-2'), { clickCount: 3 });
  await p.keyboard.type('ls /etc');
  await p.keyboard.press('Enter');
  assert.match(await text(p, '[data-n="2"]'), /You changed the command/);
  await p.click('[data-n="2"] .say button');
  assert.match(await text(p, '[data-n="2"] .say'), /you moved/);
  await p.type(T('lesson-command-free'), 'pwd\n');
  assert.match(await text(p, '[data-n="free"] .t-out'), /home.dev.site/);
  await p.click(T('lesson-next-link'));
  await p.waitForSelector(T('terminal-input'));
  assert.match(await text(p, '.teach'), /Read the lesson: Files, directories and paths/);
};

// Goes through simulations step by step, with every option of every choice, and looks for anything that does not fit.
async function simulate(p, size, scenes) {
  for (const s of scenes) {
    await go(p, `#/how/${s.id}`);
    for (const c of s.choices) for (const [v] of [...c.options].reverse()) {
      await p.click(T(`how-${c.id}-${v}`));
      assert.ok(await p.$eval(T('how-next-button'), (e) => !e.offsetParent), 'first a guess, then the story');
      assert.ok((await overflow(p)) <= 0, 'the question fits');
      await p.click(T('how-watch-button'));
      // The whole story runs inside the page, with a look at the picture after every step.
      const bad = await p.evaluate(async () => {
        const next = document.querySelector('#next');
        const still = async () => { for (let y = -1; y !== scrollY;) { y = scrollY; await new Promise((r) => { setTimeout(r, 60); }); } };
        for (let i = 1; !next.disabled; i++) {
          if (i > 20) return 'the story does not end';
          next.click();
          if (innerWidth <= 700) await still();
          const boxes = [...document.querySelectorAll('.place')].map((e) => e.getBoundingClientRect());
          const hit = boxes.some((a, k) => boxes.some((b, m) => m > k && a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
          const cut = [...document.querySelectorAll('.place, .tell')].find((e) => e.scrollWidth > e.clientWidth + 1);
          const seen = document.querySelector('.tell').getBoundingClientRect().top;
          if (innerWidth <= 700 && !boxes.some((b) => b.top >= 0 && b.bottom <= seen)) return `step ${i}: the picture is covered`;
          if (hit) return `step ${i}: places overlap`;
          if (cut) return `step ${i}: text is cut off: ${cut.textContent.slice(0, 60)}`;
          if (document.documentElement.scrollWidth > innerWidth) return `step ${i}: scrolls sideways`;
        }
        return '';
      });
      assert.equal(bad, '', `${s.id} ${c.id}=${v} at ${size}`);
      assert.ok(await p.$('.tell.end-good, .tell.end-bad'), 'the ending is marked');
    }
    for (let i = 0; i < 2; i++) await p.click(T('how-back-button'));
    await p.click(T('how-next-button'));
    await new Promise((r) => { setTimeout(r, size === 'phone' ? 700 : 450); });
    await p.screenshot({ path: join(shots, `how-${s.id}-${size}.png`) });
  }
}
async function simulations() {
  const p = await open(1366, 820);
  await simulate(p, 'desktop', SCENES);
  await go(p, '#/how/web');
  for (const [g, says] of [[0, /^Your guess was right/], [2, /^You guessed: Timed out. The answer is: The page/]]) {
    await p.click(T('how-fault-none'));
    await p.click(T(`how-guess-${g}`));
    while (!(await p.$eval(T('how-next-button'), (e) => e.disabled))) await p.click(T('how-next-button'));
    assert.match(await text(p, '#verdict'), says);
  }
  await p.screenshot({ path: join(shots, 'how-verdict.png') });
  await p.click(T('how-play-button'));
  await p.waitForFunction(() => /^Step 2/.test(document.querySelector('#count').textContent), { timeout: 15000 });
  await p.click(T('how-play-button'));
  assert.equal(await text(p, T('how-play-button')), 'Play', 'Pause stops the simulation');
  await p.click(T('how-lesson-link'));
  await p.waitForSelector(T('lesson-scene-link'));
  await p.click(T('lesson-scene-link'));
  await p.waitForSelector(T('how-play-button'));
}
// Scrolling takes time, so three phones share the scenes.
const simulationsPhone = (part) => async () => {
  const p = await open(360, 760);
  await p.setViewport({ width: 360, height: 760, isMobile: true, hasTouch: true });
  await simulate(p, 'phone', SCENES.filter((_, i) => i % 3 === part));
};

// The home page: one open topic, a level filter that holds, and all incidents on request.
async function homePage() {
  const p = await open(1366, 820);
  await go(p, '');
  const seen = () => p.$$eval('.topic[open]', (a) => a.map((d) => d.dataset.topic).join(' '));
  const incs = async () => (await p.$$('.incs li')).length;
  assert.equal(await seen(), 'start');
  assert.equal(await incs(), 3);
  await p.click(T('topic-aws'));
  assert.equal(await seen(), 'start aws');
  await p.click(T('level-advanced'));
  const levels = await p.$$eval('.topic .labs span', (a) => a.map((x) => x.textContent.split(',')[0]));
  assert.ok(levels.length > 0 && levels.every((x) => x === 'advanced'), levels.join());
  await p.screenshot({ path: join(shots, 'home-advanced.png'), fullPage: true });
  await p.click('.topic .labs a');
  await p.waitForSelector('.lesson');
  await p.goBack();
  await p.waitForSelector('.topic');
  assert.equal(await p.$eval(T('level-advanced'), (e) => e.getAttribute('aria-pressed')), 'true', 'the filter holds');
  await p.click(T('level-all'));
  for (const s of await p.$$('.topic:not([open]) summary')) await s.click();
  assert.equal((await p.$$('.topic .labs a[href^="#/lab/"]')).length, ALL.filter((l) => !l.id.startsWith('inc-')).length, 'every lab can be found');
  for (const x of SCENES) assert.ok(await p.$(T(`topic-how-${x.id}`)), x.id);
}

// The incidents have a page of their own, one click away from everywhere.
async function incidentsTab() {
  const list = ALL.filter((l) => l.id.startsWith('inc-'));
  const p = await open(1366, 820);
  await go(p, '#/progress');
  await p.click(T('nav-incidents-link'));
  await p.waitForSelector('.whole .incs');
  assert.equal(await p.$$eval('.incs li', (a) => a.length), list.length);
  assert.equal(await p.$eval('nav [aria-current]', (e) => e.textContent), 'Incidents');
  await p.screenshot({ path: join(shots, 'incidents.png'), fullPage: true });
  await p.click(T('level-advanced'));
  assert.equal(await p.$$eval('.incs li', (a) => a.length), list.filter((l) => l.level === 'advanced').length);
  assert.equal(await p.evaluate(() => document.activeElement.dataset.level), 'advanced', 'the focus stays on the filter');
  await p.click('.incs a');
  await p.waitForSelector('.term, .terminal, [data-testid^="terminal"]');
  await p.goBack();
  await p.waitForSelector('.whole .incs');
  await go(p, '');
  await p.click(T('home-all-incidents-link'));
  await p.waitForSelector('.whole .incs');
  const q = await open(360, 760);
  await go(q, '#/incidents');
  assert.ok((await overflow(q)) <= 0, 'incidents scroll sideways');
  await q.screenshot({ path: join(shots, 'incidents-phone.png') });
}

// The first visit on a phone: from the home page into the first lessons by touch.
async function firstVisit() {
  const p = await open(360, 760);
  await p.setViewport({ width: 360, height: 760, isMobile: true, hasTouch: true });
  await go(p, '');
  await p.tap(T('home-start-link'));
  await p.waitForSelector('.lesson');
  assert.equal(await p.$$eval('#journey .journey a', (a) => a.length), 5, 'the journey stands in its section on a phone');
  await p.tap(T('lesson-next-link'));
  await p.waitForSelector(T('lesson-run-0'));
  await p.tap(T('lesson-run-0'));
  await p.tap(T('lesson-run-2'));
  assert.equal(await p.$eval('aside', (e) => e.previousElementSibling.dataset.n), '2', 'the diagram follows the example');
  assert.ok((await overflow(p)) <= 0, 'lesson scrolls sideways');
  await p.$eval('[data-n="2"]', (e) => e.scrollIntoView());
  await p.screenshot({ path: join(shots, 'lesson-phone.png') });
  for (const l of LESSONS) { await go(p, `#/learn/${l.id}`); assert.ok((await overflow(p)) <= 0, `${l.id} scrolls sideways on a phone`); const cut = await p.$$eval('.try textarea', (a) => a.filter((t) => t.scrollHeight - t.clientHeight > 1).map((t) => t.value)); assert.deepEqual(cut, [], `${l.id} hides part of a command`); }
}

async function layouts(width, height, scheme) {
  const p = await open(width, height, scheme);
  for (const [name, h] of [['home', ''], ['labv', '#/lab/k8s-service'], ['lesson', '#/learn/docker-run'], ['aws', '#/lab/aws-vpc'], ['kit', '#/learn/aws-vpc'], ['how', '#/how'], ['ref', '#/reference'], ['prog', '#/progress'], ['incidents', '#/incidents']]) {
    await go(p, h);
    assert.ok((await overflow(p)) <= 0, `${name} scrolls sideways at ${width}px`);
    await p.screenshot({ path: join(shots, `${name}-${width}-${scheme}.png`), fullPage: ['home', 'kit'].includes(name) });
  }
}

const heard = (p) => p.evaluate(() => window.heard);
async function listen(p) { await p.evaluateOnNewDocument(() => { window.heard = []; document.addEventListener('drydock-sound', (e) => window.heard.push(e.detail)); }); }

async function motionAndSound() {
  const p = await open(1366, 820);
  await listen(p);
  await go(p, '');
  const crane = () => p.$eval('.trolley', (e) => e.getAttribute('transform'));
  const rest = await crane();
  await p.hover('.ship [data-id="k8s-service"]');
  await p.waitForFunction((r) => document.querySelector('.trolley').getAttribute('transform') !== r, {}, rest);
  assert.match(await text(p, '.under'), /^Kubernetes: Give Pods a stable address/);
  await go(p, '#/lab/sandbox');
  for (let i = 0; i < 6; i++) {
    await p.evaluate((n) => { Math.random = () => n; }, i / 6);
    await p.click(T('sandbox-break-button'));
    await p.click(T('lab-solution-button'));
    await p.click(T('lab-run-solution-button'));
    await p.waitForSelector('.win.pop');
  }
  await p.click('.view .cmd');
  assert.ok((await p.$eval(T('terminal-input'), (e) => e.value)).length > 2, 'a diagram item offers its command');
  for (const s of ['click', 'alarm', 'win']) assert.ok((await heard(p)).includes(s), `${s} was played`);
  await p.click(T('sound-toggle-button'));
  await p.evaluate(() => { window.heard.length = 0; });
  await type(p, 'x');
  assert.deepEqual(await heard(p), [], 'mute is silent');
  await p.reload();
  assert.equal(await text(p, T('sound-toggle-button')), 'Sound off', 'mute is remembered');
}

async function loadAndTraffic() {
  const p = await open(1366, 820);
  await go(p, '#/lab/k8s-service');
  const solve = async () => { await p.click(T('lab-solution-button')); await p.click(T('lab-run-solution-button')); };
  await solve();
  await p.click(T('view-send-traffic-button'));
  await new Promise((r) => { setTimeout(r, 700); });
  await p.screenshot({ path: join(shots, 'traffic.png') });
  await p.waitForFunction(() => / of 8 answered[:,]/.test(document.querySelector('.answer')?.textContent));
  while (!(await p.$('.win'))) await solve();
  await p.click(T('view-send-traffic-button'));
  await p.waitForFunction(() => /^8 of 8 answered, by/.test(document.querySelector('.answer')?.textContent), { timeout: 5000 });
  await new Promise((r) => { setTimeout(r, 1000); });
  await p.screenshot({ path: join(shots, 'win.png') });
  await p.click('.crumb a');
  await p.waitForSelector('.ship.loading');
  await new Promise((r) => { setTimeout(r, 1700); });
  await p.screenshot({ path: join(shots, 'loading.png') });
  await p.waitForFunction(() => !document.querySelector('.ship.loading') && !document.querySelector('[data-id="k8s-service"]').hasAttribute('transform'));
}

// The shop on the home page: crash copies, with and without repair, and pictures that react.
async function shop() {
  const p = await open(1366, 820);
  await go(p, '');
  await p.$eval('.shop', (e) => e.scrollIntoView());
  const says = (re) => p.waitForFunction((r) => new RegExp(r).test(document.querySelector('.shop-say').textContent), { timeout: 9000 }, re);
  await p.waitForSelector('.shop-req');
  await p.click(T('shop-copy-1'));
  await says('web-2 crashed');
  await p.waitForSelector('.shop-strip .is-bad');
  await p.screenshot({ path: join(shots, 'shop.png') });
  await says('balancer noticed');
  await says('It starts a new one');
  await says('All three copies are running');
  await p.click(T('shop-repair-off'));
  for (const i of [0, 1, 2]) await p.click(T(`shop-copy-${i}`));
  await says('the shop is down');
  await p.click(T('shop-copy-0'));
  await says('web-1 is running again');
  await p.click(T('shop-pause'));
  const held = await text(p, T('shop-count'));
  await new Promise((r) => setTimeout(r, 1200));
  assert.equal(await text(p, T('shop-count')), held, 'Pause stops the shop');
  await p.hover(T('topic-cicd'));
  assert.ok(await p.$('.topic.t-cicd .is-live .smoke'), 'the factory works while the pointer is on it');
  await p.hover('.shop h2');
  assert.equal(await p.$('.is-live'), null);
}
async function reducedMotion() {
  const p = await open(1366, 820);
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await go(p, '');
  assert.equal(await p.evaluate(() => document.getAnimations().length), 0, 'nothing moves on the home page');
  await p.click(T('shop-copy-0'));
  await p.waitForSelector('.shop-strip .is-ok');
  assert.equal(await p.evaluate(() => document.querySelector('.shop-req') === null && document.getAnimations().length), 0, 'nothing moves in the shop');
  await go(p, '#/lab/k8s-service');
  while (!(await p.$('.win'))) { await p.click(T('lab-solution-button')); await p.click(T('lab-run-solution-button')); }
  await p.click(T('view-send-traffic-button'));
  await p.waitForFunction(() => /^8 of 8/.test(document.querySelector('.answer')?.textContent));
  assert.equal(await p.evaluate(() => document.getAnimations().length), 0, 'nothing moves in a lab');
  await go(p, '#/how/cicd');
  await p.screenshot({ path: join(shots, 'how-ask.png') });
  await p.click(T('how-watch-button'));
  for (let i = 0; i < 4; i++) await p.click(T('how-next-button'));
  assert.equal(await p.evaluate(() => document.querySelector('.parcel') === null && document.getAnimations().length), 0, 'nothing moves in a simulation');
  await go(p, '#/learn/linux-files');
  await p.click(T('lesson-run-1'));
  assert.equal(await p.evaluate(() => document.getAnimations().length), 0, 'nothing moves in a lesson');
}

// Solves by touch at phone size, using the extra keys.
async function touch() {
  const p = await open(390, 844);
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await go(p, '#/lab/linux-files');
  await p.tap(T('terminal-input'));
  await p.keyboard.type('ls');
  await p.tap(T('terminal-run-button'));
  await p.keyboard.type('cd sh');
  await p.tap('[data-key="Tab"]');
  assert.equal(await p.$eval(T('terminal-input'), (e) => e.value), 'cd shop/');
  await p.tap(T('terminal-run-button'));
  assert.match(await text(p, '#guide'), /Step 2 of 5/);
  assert.match(await text(p, '.task'), /which port/, 'the task stays next to the terminal');
  await p.tap('[data-key="ArrowUp"]');
  await p.keyboard.type(' && echo a long command that has to wrap on a phone ');
  await p.tap('[data-key="|"]');
  const box = await p.$eval(T('terminal-input'), (e) => ({ value: e.value, hidden: e.scrollHeight - e.clientHeight, focus: document.activeElement === e }));
  assert.ok(box.value.startsWith('cd shop/') && box.value.endsWith('|') && box.focus, JSON.stringify(box));
  const covered = () => p.evaluate(() => document.querySelector('.t-in textarea').getBoundingClientRect().bottom - document.querySelector('.keys').getBoundingClientRect().top);
  assert.ok((await covered()) <= 0, 'the key bar does not cover the typed line');
  assert.ok(box.hidden <= 1, 'a wrapped command is fully visible');
  assert.ok((await overflow(p)) <= 0);
  await p.screenshot({ path: join(shots, 'touch.png') });
  for (let i = 0; i < 8; i++) await p.tap(T('terminal-run-button')).then(() => p.keyboard.type('ls -la'));
  assert.ok((await covered()) <= 0, 'still visible after a lot of output');
}

// What the ship looks like when half and all of the labs are done.
async function flooded() {
  for (const [name, n] of [['half', 0.5], ['full', 1]]) {
    const p = await open(1366, 700);
    const labs = Object.fromEntries(ALL.slice(0, Math.round(ALL.length * n)).map((l) => [l.id, { step: 1, hints: 0, done: 1, started: 1 }]));
    await p.evaluateOnNewDocument((d) => localStorage.setItem('drydock', d), JSON.stringify({ version: 1, labs, sessions: {} }));
    await go(p, '');
    await p.screenshot({ path: join(shots, `ship-${name}.png`) });
  }
}

const all = { lessons1: lessons(0), lessons2: lessons(1), simulations, simsPhone1: simulationsPhone(0), simsPhone2: simulationsPhone(1), simsPhone3: simulationsPhone(2), everyLab, homePage, incidentsTab, firstVisit, motionAndSound, touch, loadAndTraffic, reducedMotion, shop, flooded, solveByTyping, awsAnswers, incident, desktop: () => layouts(1366, 820, 'light'), night: () => layouts(1366, 820, 'dark'), phone: () => layouts(360, 760, 'light'), pane: () => layouts(720, 900, 'light') };
// Names after the command run only those parts.
const names = process.argv.slice(2);
const jobs = Object.fromEntries(Object.entries(all).filter(([n]) => !names.length || names.includes(n)));
const took = {};
const res = [];
// A few parts at a time, the long ones first: too many pages at once slow each other down until they time out.
const queue = Object.entries(jobs).entries();
await Promise.all(Array.from({ length: Math.max(2, Math.min(6, Math.floor(availableParallelism() / 2))) }, async () => {
  for (const [i, [n, f]] of queue) { const t = Date.now(); [res[i]] = await Promise.allSettled([f()]); took[n] = `${((Date.now() - t) / 1000).toFixed(0)} s`; }
}));
res.forEach((r, i) => { console.log(`${r.status === 'fulfilled' ? 'ok  ' : 'FAIL'} ${Object.keys(jobs)[i]} (${took[Object.keys(jobs)[i]]})${r.reason ? `\n${r.reason.stack}` : ''}`); });
if (problems.length) console.log('Console problems:\n' + [...new Set(problems)].join('\n'));
console.log(`Screenshots: ${shots}`);
await browser.close();
await app.close();
process.exit(problems.length || res.some((r) => r.status === 'rejected') ? 1 : 0);
