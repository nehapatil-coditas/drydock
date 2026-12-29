// The simulated terminal: output log, one input, history and Tab completion.
import { AWS_WORDS } from './sim/aws.js';
import { COMMANDS } from './sim/world.js';
import { play } from './sound.js';

const HIDDEN = new Set(['diff-text', 'prom-reload', '[', ':', 'k', 'tf', 'tofu', 'drydock-break']);
const SUBS = {
  aws: Object.keys(AWS_WORDS).join(' '),
  git: 'add branch checkout cherry-pick clone commit diff fetch init log merge pull push rebase reflog remote reset restore revert show stash status switch tag',
  docker: 'build compose exec history images inspect logs network ps pull push restart rm rmi run start stats stop system tag volume',
  kubectl: 'apply cordon create delete describe drain edit exec expose get label logs patch port-forward rollout run scale set top uncordon',
  terraform: 'apply destroy fmt force-unlock import init output plan show state validate',
  systemctl: 'disable enable reload restart start status stop', gh: 'pr run secret',
};

// JSON and boxed tables lose their shape when their lines wrap. On a small screen they scroll sideways instead.
export const isWide = (text) => /^([[{]\n|-{5,}\n\|)/.test(text);

export class Terminal {
  constructor(root, onRun) {
    this.out = root.querySelector('.t-out');
    this.input = root.querySelector('textarea');
    this.prompt = root.querySelector('.t-prompt');
    this.box = root.querySelector('.t-scroll');
    this.onRun = onRun;
    this.history = [];
    this.at = 0;
    this.input.addEventListener('keydown', (e) => this.key(e));
    this.input.addEventListener('input', () => this.fit());
    // Keys that phone keyboards lack. pointerdown is cancelled so the keyboard stays open.
    root.querySelector('.keys').addEventListener('pointerdown', (e) => e.preventDefault());
    root.querySelector('.keys').addEventListener('click', (e) => { const k = e.target.dataset?.key; if (k) this.press(k); });
    this.box.addEventListener('mouseup', () => { if (!String(getSelection())) this.input.focus({ preventScroll: true }); });
  }

  // Grows with the text, so a command that wraps on a narrow screen stays readable.
  fit() { this.input.style.height = 'auto'; this.input.style.height = `${Math.min(this.input.scrollHeight, 260)}px`; this.reveal(); }
  // On touch screens the page scrolls, so keep the line being typed above the key bar.
  reveal() { if (document.activeElement === this.input && matchMedia('(pointer: coarse)').matches) this.input.scrollIntoView({ block: 'nearest' }); }
  set(v) { this.input.value = v; this.fit(); this.input.setSelectionRange(v.length, v.length); }

  // Puts a command in the prompt without running it.
  offer(cmd) {
    if (this.world.pending) { this.print('Answer the question in the terminal first.', 'dim'); return; }
    if (this.world.nest) { this.print('You are inside a container. Type exit first.', 'dim'); return; }
    this.set(cmd);
    this.input.focus();
    this.input.parentElement.classList.remove('offered');
    void this.input.offsetWidth;
    this.input.parentElement.classList.add('offered');
  }

  press(k) {
    this.input.focus();
    if (k.length > 1) this.key(new KeyboardEvent('keydown', { key: k }));
    else { play('key'); this.input.setRangeText(k, this.input.selectionStart, this.input.selectionEnd, 'end'); this.fit(); }
  }

  key(e) {
    if ((e.key.length === 1 && !e.ctrlKey && !e.metaKey) || e.key === 'Backspace') play('key');
    const one = !this.input.value.includes('\n');
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      const v = this.input.value;
      this.set('');
      if (v.trim() && this.history[this.history.length - 1] !== v) this.history.push(v);
      this.at = this.history.length;
      this.onRun(v);
    } else if (e.key === 'ArrowUp' && one && this.at > 0) { e.preventDefault(); this.set(this.history[--this.at]); }
    else if (e.key === 'ArrowDown' && one && this.at < this.history.length) { e.preventDefault(); this.set(this.history[++this.at] ?? ''); }
    else if (e.key === 'Tab' && !e.shiftKey && this.input.value) { e.preventDefault(); this.complete(); }
    else if (e.key === 'Escape') this.input.blur();
    else if (e.ctrlKey && e.key === 'l') { e.preventDefault(); this.clear(); }
    else if (e.ctrlKey && e.key === 'c' && this.input.selectionStart === this.input.selectionEnd) { e.preventDefault(); this.echo(this.input.value + '^C'); this.set(''); }
  }

  complete() {
    const w = this.world;
    const v = this.input.value;
    const seg = v.split(/[|;&]/).pop().trimStart();
    const parts = seg.split(/\s+/);
    const cur = parts[parts.length - 1];
    let base = parts.filter((p) => p !== 'sudo');
    let opts;
    if (base.length <= 1) opts = Object.keys(COMMANDS).filter((c) => !HIDDEN.has(c));
    else if (base.length === 2 && SUBS[base[0]]) opts = SUBS[base[0]].split(' ');
    else if (base[0] === 'aws' && base.length === 3 && AWS_WORDS[base[1]]) opts = AWS_WORDS[base[1]];
    else {
      const slash = cur.lastIndexOf('/');
      const dir = cur.slice(0, slash + 1);
      const abs = w.path(dir.replace(/^~/, w.env.HOME) || '.');
      opts = w.fs.isDir(abs) ? w.fs.list(abs).filter((n) => cur.slice(slash + 1).startsWith('.') || !n.startsWith('.')).map((n) => dir + n + (w.fs.isDir(abs === '/' ? '/' + n : `${abs}/${n}`) ? '/' : '')) : [];
      if (base[0] === 'kubectl' && w.k8s) opts.push(...w.k8s.pods.map((p) => p.name), ...Object.values(w.k8s.objs).map((o) => o.metadata.name), 'pods', 'deployments', 'services', 'events', 'nodes');
      if (base[0] === 'docker') opts.push(...w.docker.containers.map((c) => c.name), ...w.docker.images.map((i) => i.ref));
      if (base[0] === 'git') { const r = Object.values(w.repos)[0]; if (r) opts.push(...Object.keys(r.heads), ...Object.keys(r.tracking)); }
      if (['systemctl', 'journalctl'].includes(base[0])) opts.push(...Object.keys(w.services));
    }
    const hits = [...new Set(opts)].filter((o) => o.startsWith(cur)).sort();
    if (!hits.length) return;
    let pre = hits[0];
    for (const h of hits) while (!h.startsWith(pre)) pre = pre.slice(0, -1);
    this.set(v.slice(0, v.length - cur.length) + pre + (hits.length === 1 && !pre.endsWith('/') ? ' ' : ''));
    if (hits.length > 1 && pre === cur) this.print(hits.slice(0, 60).join('  '), 'dim');
  }

  promptText() {
    const w = this.world;
    if (w.pending) return 'Enter a value:';
    if (w.nest) return `${w.nest.label} #`;
    return `${w.cwd === w.env.HOME ? '~' : w.cwd.replace(w.env.HOME + '/', '~/')} ${w.user === 'root' ? '#' : '$'}`;
  }
  refresh() { this.prompt.textContent = this.promptText(); }
  print(text, cls = '') {
    if (!text) return;
    const d = document.createElement('div');
    d.className = isWide(text) ? `${cls} wide` : cls;
    d.textContent = text.replace(/\n$/, '');
    this.out.append(d);
    while (this.out.childElementCount > 600) this.out.firstChild.remove();
    this.box.scrollTop = this.box.scrollHeight;
  }
  echo(cmd) { this.print(`${this.promptText()} ${cmd}`, 'cmd'); }
  clear() { this.out.replaceChildren(); }
}
