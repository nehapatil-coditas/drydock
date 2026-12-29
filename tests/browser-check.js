// Drives the site in a real browser: solves labs by typing, then checks resume, undo, layout and console errors.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import puppeteer from 'puppeteer-core';
import { createApp } from '../server/index.js';
import { ALL } from '../public/js/labs/index.js';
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
  assert.match(await text(p, '#app'), /Linux1 of 4/);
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
  for (const l of [...ALL, { id: 'sandbox' }]) {
    await go(p, `#/lab/${l.id}`);
    for (const t of await p.$$('.tabs button')) { await t.click(); assert.doesNotMatch(await text(p, '#view'), /could not be drawn|undefined|\[object/, `${l.id} view`); }
  }
}

// Reads lessons like a visitor: runs every example, answers wrong and right, then goes on to the lab.
async function lessons() {
  const p = await open(1366, 820);
  for (const l of LESSONS) {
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
    if (['linux-files', 'k8s-service', 'git-first', 'start-devops'].includes(l.id)) { await p.evaluate(() => scrollTo(0, 500)); await p.screenshot({ path: join(shots, `lesson-${l.id}.png`) }); await p.screenshot({ path: join(shots, `lesson-${l.id}-full.png`), fullPage: true }); }
  }
  await go(p, '#/progress');
  assert.match(await text(p, '#app'), /Learned29 of 29/);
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
}

// The first visit on a phone: from the home page into the first lessons by touch.
async function firstVisit() {
  const p = await open(360, 760);
  await p.setViewport({ width: 360, height: 760, isMobile: true, hasTouch: true });
  await go(p, '');
  await p.tap(T('home-start-link'));
  await p.waitForSelector('.lesson');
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
  for (const [name, h] of [['home', ''], ['labv', '#/lab/k8s-service'], ['lesson', '#/learn/docker-run'], ['ref', '#/reference'], ['prog', '#/progress'], ['real', 'real.html']]) {
    await go(p, h);
    if (name === 'real') await p.waitForFunction(() => !/Checking/.test(document.querySelector('#status').textContent));
    assert.ok((await overflow(p)) <= 0, `${name} scrolls sideways at ${width}px`);
    await p.screenshot({ path: join(shots, `${name}-${width}-${scheme}.png`), fullPage: name === 'home' });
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

async function reducedMotion() {
  const p = await open(1366, 820);
  await p.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await go(p, '');
  assert.equal(await p.evaluate(() => document.getAnimations().length), 0, 'nothing moves on the home page');
  await go(p, '#/lab/k8s-service');
  while (!(await p.$('.win'))) { await p.click(T('lab-solution-button')); await p.click(T('lab-run-solution-button')); }
  await p.click(T('view-send-traffic-button'));
  await p.waitForFunction(() => /^8 of 8/.test(document.querySelector('.answer')?.textContent));
  assert.equal(await p.evaluate(() => document.getAnimations().length), 0, 'nothing moves in a lab');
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

// Real Mode in the page itself. Skipped, and reported as skipped, when Docker or the image is missing.
async function realMode() {
  const p = await open(1366, 820);
  await go(p, 'real.html');
  await p.waitForFunction(() => !/Checking/.test(document.querySelector('#status').textContent));
  if (!(await p.$('#status.ready'))) return 'skipped: ' + (await text(p, '#status'));
  await p.click(T('real-start-json-logs'));
  await p.waitForFunction(() => /real:~/.test(document.querySelector('#xterm').textContent), { timeout: 20000 });
  await p.click(T('real-check-button'));
  await p.waitForSelector('#result.fail');
  await p.click('#xterm');
  await p.keyboard.type("jq -r 'select(.ms > 1000) | .route' app.jsonl | sort -u > slow.txt; jq -s 'map(select(.status == 500)) | length' app.jsonl > errors.txt; echo fin''ished\n");
  await p.waitForFunction(() => /finished/.test(document.querySelector('#xterm').textContent), { timeout: 20000 });
  await p.screenshot({ path: join(shots, 'real-session.png') });
  const cut = await p.evaluate(() => {
    const edge = document.querySelector('.xterm-screen').getBoundingClientRect().right;
    const r = document.createRange();
    return Math.max(...[...document.querySelectorAll('.xterm-rows > div')].map((d) => { r.selectNodeContents(d); return r.getBoundingClientRect().right - edge; }));
  });
  assert.ok(cut < 1, `terminal text is cut off by ${cut}px`);
  await p.click(T('real-check-button'));
  await p.waitForSelector('#result.pass');
  await p.click(T('real-leave-button'));
  return '';
}

const jobs = { lessons, firstVisit, realMode, motionAndSound, touch, loadAndTraffic, reducedMotion, flooded, solveByTyping, incident, everyLab, desktop: () => layouts(1366, 820, 'light'), night: () => layouts(1366, 820, 'dark'), phone: () => layouts(360, 760, 'light'), pane: () => layouts(720, 900, 'light') };
const res = await Promise.allSettled(Object.values(jobs).map((f) => f()));
res.forEach((r, i) => { console.log(`${r.status === 'fulfilled' ? 'ok  ' : 'FAIL'} ${Object.keys(jobs)[i]}${r.value ? ` (${r.value})` : ''}${r.reason ? `\n${r.reason.stack}` : ''}`); });
if (problems.length) console.log('Console problems:\n' + [...new Set(problems)].join('\n'));
console.log(`Screenshots: ${shots}`);
await browser.close();
await app.close();
process.exit(problems.length || res.some((r) => r.status === 'rejected') ? 1 : 0);
