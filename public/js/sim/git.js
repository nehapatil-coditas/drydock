// A small Git: snapshot commits, refs, index, three-way merge, rebase, stash, reflog and simulated remotes.
import { absent } from './guard.js';
import { getopt } from './shell.js';
import { CmdError, dirname, globToRe } from './vfs.js';
import { hash } from './util.js';

const fail = (m, code = 1) => { const e = new CmdError(m, code); e.raw = true; throw e; };
const split = (s) => { const l = s.split('\n'); if (l[l.length - 1] === '') l.pop(); return l; };
const same = (a, b) => JSON.stringify(sortObj(a)) === JSON.stringify(sortObj(b));
const sortObj = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1)));

// ---- diff and merge ---------------------------------------------------------------------------

// Hunks as { s, e, lines }: replace base[s, e) with lines.
export function hunks(a, b) {
  const n = a.length;
  const m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const out = [];
  let i = 0;
  let j = 0;
  let cur = null;
  const open = () => (cur ??= { s: i, e: i, lines: [], j });
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) { if (cur) { out.push(cur); cur = null; } i++; j++; }
    else if (j >= m || (i < n && L[i + 1][j] >= L[i][j + 1])) { open(); i++; cur.e = i; }
    else { open(); cur.lines.push(b[j]); j++; }
  }
  if (cur) out.push(cur);
  return out;
}

export function unified(aText, bText, an, bn) {
  if (aText === bText) return '';
  const a = split(aText ?? '');
  const b = split(bText ?? '');
  const hs = hunks(a, b);
  let out = `--- ${an}\n+++ ${bn}\n`;
  let i = 0;
  while (i < hs.length) {
    const group = [hs[i++]];
    while (i < hs.length && hs[i].s - group[group.length - 1].e <= 6) group.push(hs[i++]);
    const s = Math.max(0, group[0].s - 3);
    const e = Math.min(a.length, group[group.length - 1].e + 3);
    const body = [];
    let p = s;
    let add = 0;
    for (const h of group) {
      while (p < h.s) body.push(' ' + a[p++]);
      while (p < h.e) body.push('-' + a[p++]);
      for (const l of h.lines) body.push('+' + l);
      add += h.lines.length - (h.e - h.s);
    }
    while (p < e) body.push(' ' + a[p++]);
    const bs = group[0].j - (group[0].s - s);
    out += `@@ -${s + 1},${e - s} +${bs + 1},${e - s + add} @@\n${body.join('\n')}\n`;
  }
  return out;
}

export function merge3(baseT, aT, bT, la = 'HEAD', lb = 'theirs') {
  if (aT === bT || bT === baseT) return { text: aT, conflict: false };
  if (aT === baseT) return { text: bT, conflict: false };
  const base = split(baseT ?? '');
  const ha = hunks(base, split(aT ?? ''));
  const hb = hunks(base, split(bT ?? ''));
  const out = [];
  let pos = 0;
  let conflict = false;
  const apply = (hs, s, e) => { const r = []; let p = s; for (const h of hs) { r.push(...base.slice(p, h.s), ...h.lines); p = h.e; } r.push(...base.slice(p, e)); return r; };
  while (ha.length || hb.length) {
    const s = Math.min(ha[0]?.s ?? Infinity, hb[0]?.s ?? Infinity);
    let e = s;
    const ga = [];
    const gb = [];
    for (let grew = true; grew;) {
      grew = false;
      for (const [q, g] of [[ha, ga], [hb, gb]]) {
        while (q.length && (q[0].s < e || q[0].s === s || (q[0].s === e && (ga.length || gb.length)))) { const h = q.shift(); g.push(h); e = Math.max(e, h.e); grew = true; }
      }
    }
    out.push(...base.slice(pos, s));
    const ra = apply(ga, s, e);
    const rb = apply(gb, s, e);
    if (!gb.length || ra.join('\n') === rb.join('\n')) out.push(...ra);
    else if (!ga.length) out.push(...rb);
    else { conflict = true; out.push(`<<<<<<< ${la}`, ...ra, '=======', ...rb, `>>>>>>> ${lb}`); }
    pos = e;
  }
  out.push(...base.slice(pos));
  return { text: out.length ? out.join('\n') + '\n' : '', conflict };
}

// ---- repository -------------------------------------------------------------------------------

export function initRepo(w, root, url) {
  w.fs.mkdirp(root + '/.git');
  w.repos[root] = { objects: {}, heads: {}, tags: {}, tracking: {}, HEAD: { ref: 'main' }, index: {}, stash: [], reflog: [], url: url ?? null, state: null };
  syncDotGit(w, root);
  return w.repos[root];
}

function syncDotGit(w, root) {
  const r = w.repos[root];
  w.fs.nodes[root + '/.git/HEAD'] = { t: 'f', c: r.HEAD.ref ? `ref: refs/heads/${r.HEAD.ref}\n` : `${r.HEAD.id}\n`, m: 0o644, o: w.user };
}

export function findRepo(w, from = w.cwd) {
  for (let d = from; ; d = dirname(d)) { if (w.repos[d]) return { root: d, r: w.repos[d] }; if (d === '/') return null; }
}

const headId = (r) => (r.HEAD.ref ? r.heads[r.HEAD.ref] ?? null : r.HEAD.id);
const treeOf = (r, id) => (id ? r.objects[id].tree : {});

export function commitTo(w, r, msg, parents, tree, extra = {}) {
  const id = hash(JSON.stringify([msg, parents, tree, w.tick, Object.keys(r.objects).length]));
  r.objects[id] = { tree: { ...tree }, parents: parents.filter(Boolean), msg, author: extra.author ?? 'Dev <dev@drydock.local>', date: w.now().toUTCString() };
  return id;
}

function move(w, root, r, id, why) {
  if (r.HEAD.ref) r.heads[r.HEAD.ref] = id;
  else r.HEAD = { id };
  r.reflog.unshift({ id, why });
  syncDotGit(w, root);
}

// Test and lab helper: history is a list of { msg, files, branch?, author? }
export function seedRepo(w, root, history, { url, branch = 'main' } = {}) {
  const r = initRepo(w, root, url);
  const prev = w.user;
  w.fs.user = 'dev';
  let tree = {};
  for (const h of history) {
    if (h.branch) { r.heads[h.branch] ??= r.heads[h.from ?? 'main']; r.HEAD = { ref: h.branch }; tree = { ...treeOf(r, headId(r)) }; }
    for (const [p, c] of Object.entries(h.files ?? {})) { if (c == null) delete tree[p]; else tree[p] = c; }
    move(w, root, r, commitTo(w, r, h.msg, [headId(r)], tree, { author: h.author }), `commit: ${h.msg}`);
    w.tick++;
  }
  r.HEAD = { ref: branch };
  checkoutTree(w, root, r, {}, treeOf(r, headId(r)));
  if (url) { w.remotes[url] = { objects: structuredClone(r.objects), heads: { main: r.heads.main } }; r.tracking = { 'origin/main': r.heads.main }; r.upstream = { main: 'origin/main' }; }
  syncDotGit(w, root);
  w.fs.user = prev;
  return r;
}

function ignored(w, root) {
  const pats = split(w.fs.get(root + '/.gitignore')?.c ?? '').map((l) => l.trim()).filter((l) => l && l[0] !== '#');
  return (p) => pats.some((g) => { const dir = g.endsWith('/'); const re = globToRe(g.replace(/^\/|\/$/g, '')); const segs = p.split('/'); return (dir ? segs.slice(0, -1) : segs).some((s) => re.test(s)) || re.test(p); });
}

function workTree(w, root) {
  const out = {};
  for (const p of w.fs.walk(root)) if (w.fs.get(p).t === 'f' && !p.startsWith(root + '/.git/')) out[p.slice(root.length + 1)] = w.fs.get(p).c;
  return out;
}

function checkoutTree(w, root, r, from, to) {
  for (const p of Object.keys(from)) if (!(p in to) && w.fs.exists(`${root}/${p}`)) {
    w.fs.remove(`${root}/${p}`);
    for (let d = dirname(`${root}/${p}`); d !== root && !w.fs.list(d).length; d = dirname(d)) w.fs.remove(d);
  }
  for (const [p, c] of Object.entries(to)) {
    const abs = `${root}/${p}`;
    if (w.fs.get(abs)?.c === c) continue;
    w.fs.mkdirp(dirname(abs));
    w.fs.nodes[abs] = { t: 'f', m: /\.sh$/.test(p) ? 0o755 : 0o644, o: 'dev', ...w.fs.nodes[abs], c };
  }
  r.index = { ...to };
}

function changes(a, b) {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].sort().filter((p) => a[p] !== b[p]).map((p) => [p, !(p in a) ? 'A' : !(p in b) ? 'D' : 'M']);
}

function status(w, root, r) {
  const head = treeOf(r, headId(r));
  const work = workTree(w, root);
  const ig = ignored(w, root);
  const unmerged = r.state?.conflicts ?? [];
  const staged = changes(head, r.index).filter(([p]) => !unmerged.includes(p));
  const un = changes(r.index, work);
  return { staged, modified: un.filter(([p, s]) => s !== 'A' && !unmerged.includes(p)), untracked: un.filter(([p, s]) => s === 'A' && !ig(p)).map(([p]) => p), unmerged };
}

const isClean = (s) => !s.staged.length && !s.modified.length && !s.unmerged.length;

export function resolveRev(r, rev, say) {
  if (!rev) return headId(r);
  const m = /^(.*?)((?:[~^]\d*)*)$/.exec(rev);
  let id;
  const b = m[1];
  const rl = /^(?:HEAD)?@\{(\d+)\}$/.exec(b);
  if (b === 'HEAD' || b === '@') id = headId(r);
  else if (rl) id = r.reflog[Number(rl[1])]?.id;
  else if (b === 'ORIG_HEAD') id = r.orig;
  else id = r.heads[b] ?? r.tracking[b] ?? r.tags[b] ?? (b.length >= 4 ? Object.keys(r.objects).find((k) => k.startsWith(b)) : null);
  for (const t of m[2].match(/[~^]\d*/g) ?? []) {
    const n = t.length > 1 ? Number(t.slice(1)) : 1;
    if (t[0] === '^') id = r.objects[id]?.parents[n - 1];
    else for (let i = 0; i < n; i++) id = r.objects[id]?.parents[0];
  }
  if (!id) fail(say ? say(rev) : `fatal: ambiguous argument '${rev}': unknown revision or path not in the working tree.\nUse '--' to separate paths from revisions, like this:\n'git <command> [<revision>...] -- [<file>...]'`, say?.code ?? 128);
  return id;
}

export function ancestors(objects, id) {
  const seen = new Set();
  const q = id ? [id] : [];
  while (q.length) { const x = q.shift(); if (seen.has(x)) continue; seen.add(x); q.push(...(objects[x]?.parents ?? [])); }
  return seen;
}

function mergeBase(r, a, b) {
  const A = ancestors(r.objects, a);
  return [...ancestors(r.objects, b)].find((x) => A.has(x)) ?? null;
}

function mergeTrees(base, ours, theirs, la, lb) {
  const tree = {};
  const conflicts = [];
  for (const p of new Set([...Object.keys(ours), ...Object.keys(theirs)])) {
    const [b, a, t] = [base[p], ours[p], theirs[p]];
    if (a === t || t === b) { if (a != null) tree[p] = a; }
    else if (a === b) { if (t != null) tree[p] = t; }
    else { const m = merge3(b ?? '', a ?? '', t ?? '', la, lb); tree[p] = m.text; if (m.conflict) conflicts.push(p); }
  }
  return { tree, conflicts };
}

function requireClean(w, root, r, what) {
  const s = status(w, root, r);
  if (s.unmerged.length && what !== 'checkout') fail(`error: ${{ merge: 'Merging', rebase: 'Rebasing', revert: 'Reverting' }[what] ?? 'Cherry-picking'} is not possible because you have unmerged files.\nhint: Fix them up in the work tree, and then use 'git add/rm <file>'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.`, 128);
  if (!isClean(s) && what === 'rebase') fail(`error: cannot rebase: ${s.modified.length ? 'You have unstaged changes' : 'Your index contains uncommitted changes'}.\nerror: ${s.modified.length && s.staged.length ? 'Additionally, your index contains uncommitted changes.\nerror: ' : ''}Please commit or stash them.`);
  if (!isClean(s)) fail(`error: Your local changes to the following files would be overwritten by ${what}:\n${[...s.staged, ...s.modified].map(([p]) => `\t${p}`).join('\n')}\nPlease commit your changes or stash them before you ${{ checkout: 'switch branches' }[what] ?? what}.\nAborting`);
}

// Applies one commit's change on top of HEAD. Returns false when it stops on a conflict.
function replay(w, root, r, id, { reverse, label, msg }) {
  const c = r.objects[id];
  const parent = treeOf(r, c.parents[0]);
  const [base, theirs] = reverse ? [c.tree, parent] : [parent, c.tree];
  const ours = treeOf(r, headId(r));
  const m = mergeTrees(base, ours, theirs, 'HEAD', label);
  checkoutTree(w, root, r, ours, m.tree);
  if (m.conflicts.length) { r.index = { ...m.tree }; return m.conflicts; }
  if (!same(m.tree, ours)) move(w, root, r, commitTo(w, r, msg, [headId(r)], m.tree, { author: c.author }), `${reverse ? 'revert' : 'pick'}: ${msg}`);
  return null;
}

function continueRebase(w, root, r) {
  const st = r.state;
  while (st.todo.length) {
    const id = st.todo[0];
    const msg = r.objects[id].msg;
    const conflicts = replay(w, root, r, id, { label: `${id.slice(0, 7)} (${msg})`, msg });
    st.todo.shift();
    if (conflicts) { st.theirs = id; st.conflicts = conflicts; st.msg = msg; return { out: conflicts.map((p) => `CONFLICT (content): Merge conflict in ${p}`).join('\n'), err: `error: could not apply ${id.slice(0, 7)}... ${msg}\nhint: Resolve the conflicts, run "git add <file>", then "git rebase --continue".\nhint: To go back to where you started, run "git rebase --abort".`, code: 1 }; }
  }
  const tip = headId(r);
  r.heads[st.branch] = tip;
  r.HEAD = { ref: st.branch };
  r.state = null;
  r.reflog.unshift({ id: tip, why: `rebase (finish): returning to refs/heads/${st.branch}` });
  syncDotGit(w, root);
  return `Successfully rebased and updated refs/heads/${st.branch}.`;
}

function reachable(r, id) { return [...ancestors(r.objects, id)].sort((a, b) => Object.keys(r.objects).indexOf(b) - Object.keys(r.objects).indexOf(a)); }

// How many commits a branch has that its upstream lacks, and the other way round.
function apart(r, id, up) {
  const a = ancestors(r.objects, id);
  const b = ancestors(r.objects, up);
  return { ahead: [...a].filter((x) => !b.has(x)).length, behind: [...b].filter((x) => !a.has(x)).length };
}
const upstream = (r, b = r.HEAD.ref) => { const n = r.upstream?.[b]; return n && r.tracking[n] ? n : null; };

function decorations(r, id) {
  const d = [];
  const h = headId(r) === id;
  if (h) d.push(r.HEAD.ref ? `HEAD -> ${r.HEAD.ref}` : 'HEAD');
  for (const [n, v] of Object.entries(r.heads)) if (v === id && !(h && n === r.HEAD.ref)) d.push(n);
  for (const [n, v] of Object.entries(r.tracking)) if (v === id) d.push(n);
  for (const [n, v] of Object.entries(r.tags)) if (v === id) d.push(`tag: ${n}`);
  return d.length ? ` (${d.join(', ')})` : '';
}

const diffTrees = (a, b, only) => changes(a, b).filter(([p]) => !only?.length || only.some((o) => p === o || p.startsWith(o + '/'))).map(([p, s]) => `diff --git a/${p} b/${p}\n${s === 'A' ? 'new file\n' : s === 'D' ? 'deleted file\n' : ''}${unified(a[p] ?? '', b[p] ?? '', s === 'A' ? '/dev/null' : `a/${p}`, s === 'D' ? '/dev/null' : `b/${p}`)}`).join('');

const sub = {
  status({ w, root, r, args }) {
    const s = status(w, root, r);
    if (args.some((a) => a === '-s' || a === '--short' || a === '--porcelain')) return [...s.unmerged.map((p) => `UU ${p}`), ...s.staged.map(([p, x]) => `${x}  ${p}`), ...s.modified.map(([p, x]) => ` ${x} ${p}`), ...s.untracked.map((p) => `?? ${p}`)].join('\n');
    const word = { A: 'new file', M: 'modified', D: 'deleted' };
    let out = r.HEAD.ref ? `On branch ${r.HEAD.ref}\n` : `HEAD detached at ${r.HEAD.id.slice(0, 7)}\n`;
    const name = upstream(r);
    if (name) {
      const { ahead, behind } = apart(r, headId(r), r.tracking[name]);
      out += ahead && behind ? `Your branch and '${name}' have diverged,\nand have ${ahead} and ${behind} different commits each, respectively.\n  (use "git pull" if you want to integrate the remote branch with yours)\n` : ahead ? `Your branch is ahead of '${name}' by ${ahead} commit${ahead > 1 ? 's' : ''}.\n  (use "git push" to publish your local commits)\n` : behind ? `Your branch is behind '${name}' by ${behind} commit${behind > 1 ? 's' : ''}, and can be fast-forwarded.\n  (use "git pull" to update your local branch)\n` : `Your branch is up to date with '${name}'.\n`;
    }
    if (r.state?.kind === 'rebase') out += `\nYou are currently rebasing branch '${r.state.branch}'.\n`;
    if (r.state?.kind === 'merge') out += s.unmerged.length ? '\nYou have unmerged paths. Fix conflicts, "git add" them, then "git commit".\n' : '\nAll conflicts fixed but you are still merging. Run "git commit".\n';
    if (s.unmerged.length) out += `\nUnmerged paths:\n${s.unmerged.map((p) => `\tboth modified:   ${p}`).join('\n')}\n`;
    if (s.staged.length) out += `\nChanges to be committed:\n${s.staged.map(([p, x]) => `\t${word[x]}:   ${p}`).join('\n')}\n`;
    if (s.modified.length) out += `\nChanges not staged for commit:\n${s.modified.map(([p, x]) => `\t${word[x]}:   ${p}`).join('\n')}\n`;
    if (s.untracked.length) out += `\nUntracked files:\n${s.untracked.map((p) => `\t${p}`).join('\n')}\n`;
    if (isClean(s) && !s.untracked.length) out += 'nothing to commit, working tree clean\n';
    return out;
  },
  add({ w, root, r, args, rel }) {
    const work = workTree(w, root);
    const ig = ignored(w, root);
    const { f, _ } = getopt(args);
    const all = f.A || f.all || f.u;
    const pats = all && !_.length ? [''] : _.map(rel);
    if (!pats.length) return { err: 'Nothing specified, nothing added.\nhint: Maybe you wanted to say \'git add .\'?\nhint: Disable this message with "git config set advice.addEmptyPathspec false"' };
    for (const p of pats) {
      const hit = [...new Set([...Object.keys(work), ...Object.keys(r.index)])].filter((k) => (!p || k === p || k.startsWith(p + '/')) && (k in r.index || !ig(k) || f.f));
      if (!hit.length && p) fail(p in work ? `The following paths are ignored by one of your .gitignore files:\n${p}\nhint: Use -f if you really want to add them.\nhint: Disable this message with "git config set advice.addIgnoredFile false"` : `fatal: pathspec '${p}' did not match any files`, p in work ? 1 : 128);
      for (const k of hit) {
        if (k in work) r.index[k] = work[k]; else delete r.index[k];
        if (r.state?.conflicts) r.state.conflicts = r.state.conflicts.filter((c) => c !== k);
      }
    }
    return '';
  },
  commit({ w, root, r, args }) {
    const { f, all } = getopt(args, 'm message');
    if (f.a) { const work = workTree(w, root); for (const k of Object.keys(r.index)) { if (k in work) r.index[k] = work[k]; else delete r.index[k]; } if (r.state) r.state.conflicts = []; }
    if (r.state?.conflicts?.length) fail('error: Committing is not possible because you have unmerged files.\nhint: Fix them up, in the work tree, and then use \'git add/rm <file>\'\nhint: as appropriate to mark resolution and make a commit.\nfatal: Exiting because of an unresolved conflict.', 128);
    const head = headId(r);
    let msg = (all.m ?? all.message)?.join('\n\n');
    if (f.amend) {
      if (!head) fail('fatal: You have nothing yet to amend.', 128);
      msg ??= r.objects[head].msg;
      move(w, root, r, commitTo(w, r, msg, r.objects[head].parents, r.index), `commit (amend): ${msg}`);
    } else {
      if (r.state?.kind === 'merge') msg ??= r.state.msg;
      if (r.state?.kind === 'pick') msg ??= r.state.msg;
      if (same(r.index, treeOf(r, head)) && r.state?.kind !== 'merge' && !f['allow-empty']) return { out: sub.status({ w, root, r, args: [] }), code: 1 };
      if (!msg) fail('simulator: the real Git now opens a text editor for the message. That is not simulated, so give the message with -m.');
      const parents = r.state?.kind === 'merge' ? [head, r.state.theirs] : [head];
      move(w, root, r, commitTo(w, r, msg, parents, r.index), `commit: ${msg}`);
      if (r.state && r.state.kind !== 'rebase') r.state = null;
    }
    const n = changes(treeOf(r, r.objects[headId(r)].parents[0]), r.index).length;
    return `[${r.HEAD.ref ?? 'detached HEAD'} ${headId(r).slice(0, 7)}] ${msg.split('\n')[0]}\n ${n} file${n === 1 ? '' : 's'} changed`;
  },
  log({ r, args }) {
    const { f, _ } = getopt(args.map((a) => a.replace(/^-(\d+)$/, '--n=$1')), 'n');
    const range = _[0]?.split('..');
    let ids = f.all ? [...new Set([...Object.values(r.heads), ...Object.values(r.tracking), headId(r)].filter(Boolean).flatMap((x) => reachable(r, x)))].sort((a, b) => Object.keys(r.objects).indexOf(b) - Object.keys(r.objects).indexOf(a)) : reachable(r, resolveRev(r, range?.[range.length - 1] || undefined));
    if (!ids.length) fail(`fatal: your current branch '${r.HEAD.ref}' does not have any commits yet`, 128);
    if (range?.length === 2) { const ex = ancestors(r.objects, resolveRev(r, range[0])); ids = ids.filter((x) => !ex.has(x)); }
    if (f.n) ids = ids.slice(0, Number(f.n));
    return ids.map((id) => {
      const c = r.objects[id];
      const g = f.graph ? (c.parents.length > 1 ? '*   ' : '* ') : '';
      if (f.oneline) return `${g}${id.slice(0, 7)}${decorations(r, id)} ${c.msg.split('\n')[0]}`;
      return `commit ${id}${decorations(r, id)}\nAuthor: ${c.author}\nDate:   ${c.date}\n\n${c.msg.split('\n').map((l) => '    ' + l).join('\n')}\n${f.p ? '\n' + diffTrees(treeOf(r, c.parents[0]), c.tree) : ''}`;
    }).join('\n');
  },
  show({ r, args }) {
    const [rev, path] = (args.filter((a) => a[0] !== '-')[0] ?? 'HEAD').split(':');
    const id = resolveRev(r, rev);
    if (!id) fail(`fatal: your current branch '${r.HEAD.ref}' does not have any commits yet`, 128);
    const c = r.objects[id];
    if (path) return c.tree[path] ?? fail(`fatal: path '${path}' does not exist in '${rev}'`, 128);
    return `commit ${id}${decorations(r, id)}\nAuthor: ${c.author}\nDate:   ${c.date}\n\n    ${c.msg}\n\n${diffTrees(treeOf(r, c.parents[0]), c.tree)}`;
  },
  diff({ w, root, r, args, rel }) {
    const { f, _ } = getopt(args);
    const isRev = (x) => { try { resolveRev(r, x); return true; } catch { return false; } };
    const revs = [];
    while (_.length && (_[0].includes('..') || isRev(_[0]))) revs.push(...(_.shift().split(/\.{2,3}/)));
    const only = _.map(rel);
    const work = workTree(w, root);
    const tracked = Object.fromEntries(Object.entries(work).filter(([p]) => p in r.index));
    const [a, b] = f.staged || f.cached ? [treeOf(r, headId(r)), r.index] : revs.length > 1 ? revs.map((x) => treeOf(r, resolveRev(r, x))) : revs.length ? [treeOf(r, resolveRev(r, revs[0])), tracked] : [r.index, tracked];
    if (f['name-only']) return changes(a, b).map(([p]) => p).join('\n');
    return diffTrees(a, b, only);
  },
  branch({ r, args }) {
    const { f, all, _ } = getopt(args, 'u set-upstream-to');
    const to = f.u ?? f['set-upstream-to'];
    if (to) {
      const b = _[0] ?? r.HEAD.ref;
      if (!r.tracking[to]) fail(`fatal: the requested upstream branch '${to}' does not exist\nhint:\nhint: If you are planning on basing your work on an upstream\nhint: branch that already exists at the remote, you may need to\nhint: run "git fetch" to retrieve it.\nhint:\nhint: If you are planning to push out a new local branch that\nhint: will track its remote counterpart, you may want to use\nhint: "git push -u" to set the upstream config as you push.\nhint: Disable this message with "git config set advice.setUpstreamFailure false"`, 128);
      (r.upstream ??= {})[b] = to;
      return `branch '${b}' set up to track '${to}'.`;
    }
    if (f['show-current']) return r.HEAD.ref ?? '';
    if (f.d || f.D || f.delete) {
      for (const n of _) {
        if (!r.heads[n]) fail(`error: branch '${n}' not found.`);
        if (n === r.HEAD.ref) fail(`error: Cannot delete branch '${n}' checked out here`);
        if (!f.D && !ancestors(r.objects, headId(r)).has(r.heads[n])) fail(`error: The branch '${n}' is not fully merged.\nIf you are sure you want to delete it, run 'git branch -D ${n}'.`);
        delete r.heads[n];
        if (r.upstream) delete r.upstream[n];
      }
      return `Deleted branch ${_.join(', ')}.`;
    }
    if (f.m || f.M) { const [to] = _.slice(-1); if (to === r.HEAD.ref) return ''; r.heads[to] = headId(r); delete r.heads[r.HEAD.ref]; if (upstream(r)) { r.upstream[to] = r.upstream[r.HEAD.ref]; delete r.upstream[r.HEAD.ref]; } r.HEAD = { ref: to }; return ''; }
    if (_.length) { if (r.heads[_[0]]) fail(`fatal: a branch named '${_[0]}' already exists.`, 128); checkName(_[0]); r.heads[_[0]] = resolveRev(r, _[1], (x) => `fatal: not a valid object name: '${x}'`); return ''; }
    const wide = Math.max(...Object.keys(r.heads).map((n) => n.length));
    const state = (n) => {
      const up = upstream(r, n);
      if (!up) return '';
      const { ahead, behind } = apart(r, r.heads[n], r.tracking[up]);
      const t = [ahead && `ahead ${ahead}`, behind && `behind ${behind}`].filter(Boolean).join(', ');
      return all.v.length > 1 ? ` [${up}${t ? `: ${t}` : ''}]` : t ? ` [${t}]` : '';
    };
    const rows = Object.keys(r.heads).sort().map((n) => (n === r.HEAD.ref ? '* ' : '  ') + (f.v ? `${n.padEnd(wide)} ${r.heads[n].slice(0, 7)}${state(n)} ${r.objects[r.heads[n]].msg}` : n));
    if (f.a || f.r) rows.push(...Object.keys(r.tracking).map((n) => `  remotes/${n}`));
    return rows.join('\n');
  },
  switch(c) {
    const to = c.args.filter((a) => a[0] !== '-')[0];
    if (to && !c.args.some((a) => /^-(c|C|d|-create|-force-create|-detach)$/.test(a)) && !c.r.heads[to] && !c.r.tracking[`origin/${to}`]) { const id = resolveRev(c.r, to, (x) => `fatal: invalid reference: ${x}`); if (id) fail(`fatal: a branch is expected, got '${to}'\nhint: If you want to detach HEAD at the commit, try again with the --detach option.`, 128); }
    return sub.checkout({ ...c, args: c.args.map((a) => (a === '-c' ? '-b' : a === '-C' ? '-B' : a)) });
  },
  checkout({ w, root, r, args, rel }) {
    const dd = args.indexOf('--');
    if (args.includes('--ours') || args.includes('--theirs')) return updated(sub.restore({ w, root, r, rel, args: args.filter((a) => a !== '--') }), args.filter((a) => a[0] !== '-').length);
    if (dd >= 0) return sub.restore({ w, root, r, rel, args: [...(dd ? ['--source=' + args[0]] : []), ...args.slice(dd + 1)] });
    const { f, _ } = getopt(args, 'b B');
    const cur = treeOf(r, headId(r));
    const name = f.b ?? f.B;
    if (name) {
      checkName(name);
      if (r.heads[name] && !f.B) fail(`fatal: a branch named '${name}' already exists`, 128);
      const id = resolveRev(r, _[0]);
      if (_[0]) { requireClean(w, root, r, 'checkout'); checkoutTree(w, root, r, cur, treeOf(r, id)); }
      if (id) r.heads[name] = id;
      r.HEAD = { ref: name };
      syncDotGit(w, root);
      return `Switched to a new branch '${name}'`;
    }
    const t = _[0] === '-' ? r.prev : _[0];
    if (!t) fail('fatal: missing branch or commit argument', 128);
    const fresh = !r.heads[t] && r.tracking[`origin/${t}`];
    if (fresh) { r.heads[t] = fresh; (r.upstream ??= {})[t] = `origin/${t}`; }
    if (!r.heads[t] && (r.index[rel(t)] != null)) return updated(sub.restore({ w, root, r, rel, args: _ }), _.length);
    const id = resolveRev(r, t, Object.assign((x) => `error: pathspec '${x}' did not match any file(s) known to git`, { code: 1 }));
    const to = treeOf(r, id);
    const s = status(w, root, r);
    const touched = new Set(changes(cur, to).map(([p]) => p));
    const clash = [...s.staged, ...s.modified].map(([p]) => p).filter((p) => touched.has(p));
    if (clash.length || s.unmerged.length) fail(`error: Your local changes to the following files would be overwritten by checkout:\n\t${clash.join('\n\t')}\nPlease commit your changes or stash them before you switch branches.\nAborting`);
    const keepIdx = Object.fromEntries(s.staged.map(([p]) => [p, r.index[p]]));
    const work = workTree(w, root);
    checkoutTree(w, root, r, cur, to);
    Object.assign(r.index, keepIdx);
    for (const [p] of s.modified) if (work[p] != null) w.fs.nodes[`${root}/${p}`].c = work[p];
    r.prev = r.HEAD.ref;
    r.HEAD = r.heads[t] ? { ref: t } : { id };
    r.reflog.unshift({ id, why: `checkout: moving to ${t}` });
    syncDotGit(w, root);
    return r.heads[t] ? `${fresh ? `branch '${t}' set up to track 'origin/${t}'.\n` : ''}Switched to ${fresh ? 'a new ' : ''}branch '${t}'` : `Note: switching to '${t}'.\nYou are in 'detached HEAD' state. Commits made here belong to no branch.\nHEAD is now at ${id.slice(0, 7)} ${r.objects[id].msg}`;
  },
  restore({ w, root, r, args, rel }) {
    const { f, _ } = getopt(args, 'source s');
    const src = f.source ?? f.s;
    const side = f.ours ? 'ours' : f.theirs ? 'theirs' : null;
    const other = r.state?.theirs;
    const from = src ? treeOf(r, resolveRev(r, src)) : f.staged ? treeOf(r, headId(r)) : r.index;
    for (const x of _) {
      const p = rel(x);
      const hits = Object.keys({ ...from, ...r.index }).filter((k) => !p || k === p || k.startsWith(p + '/'));
      if (!hits.length) fail(`error: pathspec '${x}' did not match any file(s) known to git`);
      if (side) {
        for (const k of hits.filter((h) => r.state?.conflicts?.includes(h))) {
          const text = treeOf(r, side === 'ours' ? headId(r) : other)[k] ?? fail(`error: path '${k}' does not have ${side === 'ours' ? 'our' : 'their'} version`);
          w.fs.nodes[`${root}/${k}`].c = text;
        }
        continue;
      }
      const open = !src && !f.staged && hits.find((h) => r.state?.conflicts?.includes(h));
      if (open) fail(`error: path '${open}' is unmerged`);
      for (const k of hits) {
        if (f.staged || src) { if (k in from) r.index[k] = from[k]; else delete r.index[k]; }
        if (!f.staged || f.worktree) { if (k in from) { w.fs.mkdirp(dirname(`${root}/${k}`)); w.fs.nodes[`${root}/${k}`] = { t: 'f', m: 0o644, o: 'dev', ...w.fs.nodes[`${root}/${k}`], c: from[k] }; } }
      }
    }
    return '';
  },
  reset({ w, root, r, args, rel }) {
    const { f, _ } = getopt(args);
    if (_[0] && !(rel(_[0]) in r.index) && !w.fs.exists(w.path(_[0]))) resolveRev(r, _[0]);
    if (_.length && !f.hard && !f.soft) { try { resolveRev(r, _[0]); } catch { return sub.restore({ w, root, r, rel, args: ['--staged', ..._] }); } }
    const id = resolveRev(r, _[0]);
    r.orig = headId(r);
    const before = { ...treeOf(r, headId(r)), ...r.index };
    move(w, root, r, id, `reset: moving to ${_[0] ?? 'HEAD'}`);
    if (f.hard) { checkoutTree(w, root, r, before, treeOf(r, id)); r.state = null; return `HEAD is now at ${id.slice(0, 7)} ${r.objects[id].msg}`; }
    if (!f.soft) r.index = { ...treeOf(r, id) };
    return '';
  },
  merge({ w, root, r, args }) {
    const { f, _ } = getopt(args, 'm message');
    if (f.continue) { if (r.state?.kind !== 'merge') fail('fatal: There is no merge in progress (MERGE_HEAD missing).', 128); return sub.commit({ w, root, r, args: [] }); }
    if (!_.length && upstream(r)) _.push(upstream(r));
    if (f.abort) { if (r.state?.kind !== 'merge') fail('fatal: There is no merge to abort (MERGE_HEAD missing).', 128); checkoutTree(w, root, r, workTree(w, root), treeOf(r, headId(r))); r.state = null; return ''; }
    const theirs = resolveRev(r, _[0] ?? fail('fatal: No remote for the current branch.', 128), Object.assign((x) => `merge: ${x} - not something we can merge`, { code: 1 }));
    requireClean(w, root, r, 'merge');
    const ours = headId(r);
    const base = mergeBase(r, ours, theirs);
    if (base === theirs) return 'Already up to date.';
    if (base === ours && !f['no-ff']) { checkoutTree(w, root, r, treeOf(r, ours), treeOf(r, theirs)); move(w, root, r, theirs, `merge ${_[0]}: Fast-forward`); return `Updating ${ours.slice(0, 7)}..${theirs.slice(0, 7)}\nFast-forward`; }
    if (f['ff-only']) fail("hint: Diverging branches can't be fast-forwarded, you need to either:\nhint:\nhint: \tgit merge --no-ff\nhint:\nhint: or:\nhint:\nhint: \tgit rebase\nhint:\nhint: Disable this message with \"git config set advice.diverging false\"\nfatal: Not possible to fast-forward, aborting.", 128);
    const m = mergeTrees(treeOf(r, base), treeOf(r, ours), treeOf(r, theirs), 'HEAD', _[0]);
    const msg = f.m ?? `Merge branch '${_[0]}'${r.HEAD.ref === 'main' ? '' : ` into ${r.HEAD.ref}`}`;
    checkoutTree(w, root, r, treeOf(r, ours), m.tree);
    if (m.conflicts.length) { r.state = { kind: 'merge', theirs, msg, conflicts: m.conflicts }; return { out: `${m.conflicts.map((p) => `Auto-merging ${p}\nCONFLICT (content): Merge conflict in ${p}`).join('\n')}\nAutomatic merge failed; fix conflicts and then commit the result.`, code: 1 }; }
    move(w, root, r, commitTo(w, r, msg, [ours, theirs], m.tree), `merge ${_[0]}`);
    return `Merge made by the 'ort' strategy.\n ${changes(treeOf(r, ours), m.tree).length} file(s) changed`;
  },
  rebase({ w, root, r, args }) {
    const { f, _ } = getopt(args, 'onto');
    if (f.i) fail('simulator: the real git rebase -i opens a text editor. That is not simulated. git reset --soft can also join commits.');
    if (f.abort) { const s = r.state?.kind === 'rebase' ? r.state : fail('fatal: no rebase in progress', 128); checkoutTree(w, root, r, workTree(w, root), treeOf(r, s.orig)); r.HEAD = { ref: s.branch }; r.state = null; syncDotGit(w, root); return ''; }
    if (f.continue) {
      const s = r.state?.kind === 'rebase' ? r.state : fail('fatal: no rebase in progress', 128);
      if (s.conflicts.length) fail(s.conflicts.map((p) => `${p}: needs merge`).join('\n') + '\nYou must edit all merge conflicts and then\nmark them as resolved using git add');
      if (!same(r.index, treeOf(r, headId(r)))) move(w, root, r, commitTo(w, r, s.msg, [headId(r)], r.index), `rebase (continue): ${s.msg}`);
      return continueRebase(w, root, r);
    }
    requireClean(w, root, r, 'rebase');
    if (!r.HEAD.ref) fail('simulator: rebase without a branch is real, but this site does not simulate it. Switch to a branch first.', 128);
    if (!_[0] && !upstream(r)) fail(`There is no tracking information for the current branch.\nPlease specify which branch you want to rebase against.\nSee git-rebase(1) for details.\n\n    git rebase '<branch>'\n\nIf you wish to set tracking information for this branch you can do so with:\n\n    git branch --set-upstream-to=<remote>/<branch> ${r.HEAD.ref}\n`);
    const onto = resolveRev(r, _[0] ?? upstream(r), (x) => `fatal: invalid upstream '${x}'`);
    const tip = headId(r);
    const up = ancestors(r.objects, onto);
    // A merge commit in between is dropped, and the commits are put in one line.
    if (ancestors(r.objects, tip).has(onto) && !reachable(r, tip).some((x) => !up.has(x) && r.objects[x].parents.length > 1)) return `Current branch ${r.HEAD.ref} is up to date.`;
    if (up.has(tip)) { checkoutTree(w, root, r, treeOf(r, tip), treeOf(r, onto)); move(w, root, r, onto, 'rebase: fast-forward'); return `Successfully rebased and updated refs/heads/${r.HEAD.ref}.`; }
    const todo = reachable(r, tip).filter((x) => !up.has(x) && r.objects[x].parents.length < 2).reverse();
    r.state = { kind: 'rebase', branch: r.HEAD.ref, orig: tip, todo, conflicts: [] };
    r.orig = tip;
    checkoutTree(w, root, r, treeOf(r, tip), treeOf(r, onto));
    r.HEAD = { id: onto };
    return continueRebase(w, root, r);
  },
  'cherry-pick'({ w, root, r, args }) { return pickLike(w, root, r, args, false); },
  revert({ w, root, r, args }) { return pickLike(w, root, r, args.filter((a) => a !== '--no-edit'), true); },
  stash({ w, root, r, args }) {
    const [verb = 'push', ...rest] = args;
    if (verb === 'list') return r.stash.map((s, i) => `stash@{${i}}: ${s.msg}`).join('\n');
    if (verb === 'pop' || verb === 'apply') {
      const s = r.stash[0] ?? fail('No stash entries found.');
      requireClean(w, root, r, 'merge');
      const m = mergeTrees(s.base, treeOf(r, headId(r)), s.tree, 'Updated upstream', 'Stashed changes');
      const idx = r.index;
      checkoutTree(w, root, r, treeOf(r, headId(r)), m.tree);
      r.index = idx;
      if (m.conflicts.length) { r.state = { kind: 'pick', conflicts: m.conflicts, msg: null }; return { out: m.conflicts.map((p) => `CONFLICT (content): Merge conflict in ${p}`).join('\n'), code: 1 }; }
      if (verb === 'pop') r.stash.shift();
      return `Restored: ${s.msg}`;
    }
    if (verb === 'drop') { r.stash.shift() ?? fail('No stash entries found.'); return 'Dropped refs/stash@{0}'; }
    if (verb === 'push' || verb === 'save' || verb[0] === '-') {
      const { f } = getopt(verb[0] === '-' ? args : rest, 'm');
      const s = status(w, root, r);
      const un = f.u || f['include-untracked'];
      if (isClean(s) && !(un && s.untracked.length)) return 'No local changes to save';
      if (!headId(r)) fail('You do not have the initial commit yet');
      const work = workTree(w, root);
      const head = treeOf(r, headId(r));
      const tree = Object.fromEntries(Object.entries(work).filter(([p]) => p in head || p in r.index || (un && s.untracked.includes(p))));
      r.stash.unshift({ msg: `${f.m ? 'On' : 'WIP on'} ${r.HEAD.ref}: ${f.m ?? r.objects[headId(r)].msg}`, tree, base: head });
      checkoutTree(w, root, r, tree, head);
      return `Saved working directory and index state ${r.stash[0].msg}`;
    }
    return fail(`fatal: subcommand wasn't specified; 'push' can't be assumed due to unexpected token '${verb}'`, 128);
  },
  tag({ r, args }) { const { f, _ } = getopt(args, 'm'); if (f.d) return _.map((x) => { const id = r.tags[x] ?? fail(`error: tag '${x}' not found.`); delete r.tags[x]; return `Deleted tag '${x}' (was ${id.slice(0, 7)})`; }).join('\n'); if (_.length && r.tags[_[0]] && !f.f) fail(`fatal: tag '${_[0]}' already exists`, 128); if (!_.length) return Object.keys(r.tags).sort().join('\n'); r.tags[_[0]] = resolveRev(r, _[1]); return ''; },
  reflog({ r }) { return r.reflog.map((e, i) => `${e.id.slice(0, 7)} HEAD@{${i}}: ${e.why}`).join('\n'); },
  rm({ w, root, r, args, rel }) { const { f, _ } = getopt(args); for (const x of _) { const p = rel(x); const h = Object.keys(r.index).filter((k) => k === p || k.startsWith(p + '/')); if (!h.length) fail(`fatal: pathspec '${x}' did not match any files`, 128); for (const k of h) { delete r.index[k]; if (!f.cached) w.fs.remove(`${root}/${k}`); } } return _.map((x) => `rm '${x}'`).join('\n'); },
  mv({ w, root, r, args, rel }) { const [a, b] = args.map(rel); w.fs.copy(`${root}/${a}`, `${root}/${b}`, true); r.index[b] = r.index[a]; delete r.index[a]; return ''; },
  remote({ w, r, args }) { if (['rm', 'remove'].includes(args[0])) { if (args[1] !== 'origin' || !r.url) fail(`error: No such remote: '${args[1]}'`, 2); r.url = null; r.tracking = {}; return ''; } if (args[0] && !['add', '-v', '--verbose', 'show'].includes(args[0])) fail(absent(`git remote ${args[0]}`)); if (args[0] === 'add') { if (r.url) fail(`error: remote ${args[1]} already exists.`, 3); r.url = args[2]; w.remotes[r.url] ??= { objects: {}, heads: {} }; return ''; } return r.url ? (args[0] === '-v' ? `origin\t${r.url} (fetch)\norigin\t${r.url} (push)` : 'origin') : ''; },
  config() { return ''; },
  blame({ r, args, rel }) {
    const p = rel(args.filter((a) => a[0] !== '-')[0] ?? '');
    const ids = reachable(r, headId(r));
    if (!ids.length) fail('fatal: no such ref: HEAD', 128);
    const text = r.objects[ids[0]].tree[p] ?? fail(`fatal: no such path '${p}' in HEAD`, 128);
    return split(text).map((l, i) => { let who = ids[0]; for (const id of ids) { if (split(r.objects[id].tree[p] ?? '').includes(l)) who = id; else break; } return `${who.slice(0, 8)} (${r.objects[who].author.split(' <')[0].padEnd(6)} ${i + 1}) ${l}`; }).join('\n');
  },
  fetch({ w, r, args }) {
    const from = args.find((a) => a[0] !== '-');
    if (from && from !== 'origin' && from !== r.url) fail(NO_REMOTE(from), 128);
    if (!r.url && !from) return '';
    const rem = w.remotes[r.url] ?? fail(NO_REMOTE('origin'), 128);
    const news = Object.entries(rem.heads).filter(([b, id]) => r.tracking[`origin/${b}`] !== id);
    Object.assign(r.objects, structuredClone(rem.objects));
    for (const [b, id] of Object.entries(rem.heads)) r.tracking[`origin/${b}`] = id;
    return news.length ? `From ${r.url}\n${news.map(([b, id]) => `   ${id.slice(0, 7)}  ${b} -> origin/${b}`).join('\n')}` : '';
  },
  pull(c) {
    if (!upstream(c.r) && !c.args.filter((a) => a[0] !== '-')[1]) fail(`There is no tracking information for the current branch.\nPlease specify which branch you want to ${c.args.includes('--rebase') ? 'rebase against' : 'merge with'}.\nSee git-pull(1) for details.\n\n    git pull <remote> <branch>\n\nIf you wish to set tracking information for this branch you can do so with:\n\n    git branch --set-upstream-to=<remote>/<branch> ${c.r.HEAD.ref}\n`);
    const out = sub.fetch(c);
    const b = c.args.filter((a) => a[0] !== '-')[1] ?? upstream(c.r).slice(7);
    if (!c.r.tracking[`origin/${b}`]) fail(`fatal: couldn't find remote ref ${b}`);
    const next = c.args.includes('--rebase') ? sub.rebase({ ...c, args: [`origin/${b}`] }) : sub.merge({ ...c, args: [`origin/${b}`] });
    return typeof next === 'string' ? `${out}\n${next}`.trim() : next;
  },
  push({ w, r, args }) {
    const track = args.some((a) => a === '-u' || a === '--set-upstream');
    const { f, _ } = getopt(args.filter((a) => a !== '-u' && a !== '--set-upstream'), 'o push-option');
    const full = _[1]?.replace(/^\+/, '');
    if (_[1]?.[0] === '+') f.f = true;
    let into = null;
    if (full?.includes(':')) { [_[1], into] = full.split(':').map((x) => x.replace(/^refs\/heads\//, '')); if (!_[1]) { _[1] = into; f.delete = true; } } else if (full) _[1] = full;
    if (_[1] === 'HEAD' && r.HEAD.ref) _[1] = r.HEAD.ref;
    if (r.url && !_[1] && !r.HEAD.ref) fail('fatal: You are not currently on a branch.\nTo push the history leading to the current (detached HEAD)\nstate now, use\n\n    git push origin HEAD:<name-of-remote-branch>\n', 128);
    if (r.url && !_[1] && !upstream(r)) fail(`fatal: The current branch ${r.HEAD.ref} has no upstream branch.\nTo push the current branch and set the remote as upstream, use\n\n    git push --set-upstream origin ${r.HEAD.ref}\n\nTo have this happen automatically for branches without a tracking\nupstream, see 'push.autoSetupRemote' in 'git help config'.\n`, 128);
    if (_[1] && !r.heads[_[1]] && !f.delete && !f.d) fail(`error: src refspec ${_[1]} does not match any\nerror: failed to push some refs to '${_[0] === 'origin' ? r.url ?? 'origin' : _[0]}'`);
    const rem = w.remotes[r.url] ?? fail(_[0] ? NO_REMOTE(_[0]) : 'fatal: No configured push destination.\nEither specify the URL from the command-line or configure a remote repository using\n\n    git remote add <name> <url>\n\nand then push using the remote name\n', 128);
    if (_[0] && _[0] !== 'origin' && _[0] !== r.url) fail(NO_REMOTE(_[0]), 128);
    const from = _[1] ?? r.HEAD.ref;
    const b = into || from;
    if (f.delete || f.d) { if (!rem.heads[b]) fail(`error: unable to delete '${b}': remote ref does not exist\nerror: failed to push some refs to '${r.url}'`); delete rem.heads[b]; delete r.tracking[`origin/${b}`]; return ` - [deleted] ${b}`; }
    const id = r.heads[from] ?? fail(`error: src refspec ${b} does not match any\nerror: failed to push some refs to '${r.url}'`);
    const old = rem.heads[b];
    const say = track ? `branch '${from}' set up to track 'origin/${b}'.\n` : '';
    if (old === id) { if (track) { r.tracking[`origin/${b}`] = id; (r.upstream ??= {})[from] = `origin/${b}`; } return `${say}Everything up-to-date`; }
    if (rem.protected?.includes(b)) fail(`remote: error: GH006: Protected branch update failed for refs/heads/${b}.\nremote: error: Changes must be made through a pull request.\nTo ${r.url}\n ! [remote rejected] ${b} -> ${b} (protected branch hook declined)\nerror: failed to push some refs to '${r.url}'`);
    const ff = !old || ancestors(r.objects, id).has(old);
    const lease = f['force-with-lease'];
    if (!ff && !f.f && !f.force && !lease) fail(`To ${r.url}\n ! [rejected]        ${b} -> ${b} (${r.objects[old] ? 'non-fast-forward' : 'fetch first'})\nerror: failed to push some refs to '${r.url}'\n${r.objects[old] ? 'hint: Updates were rejected because the tip of your current branch is behind\nhint: its remote counterpart. If you want to integrate the remote changes,\nhint: use \'git pull\' before pushing again.' : 'hint: Updates were rejected because the remote contains work that you do not\nhint: have locally. This is usually caused by another repository pushing to\nhint: the same ref. If you want to integrate the remote changes, use\nhint: \'git pull\' before pushing again.'}\nhint: See the 'Note about fast-forwards' in 'git push --help' for details.`);
    if (lease && r.tracking[`origin/${b}`] !== old) fail(`To ${r.url}\n ! [rejected]        ${b} -> ${b} (stale info)\nerror: failed to push some refs to '${r.url}'`);
    for (const x of ancestors(r.objects, id)) rem.objects[x] = structuredClone(r.objects[x]);
    rem.heads[b] = id;
    r.tracking[`origin/${b}`] = id;
    if (track) (r.upstream ??= {})[from] = `origin/${b}`;
    const ci = w.onPush?.(r.url, b, id, rem.objects[id]) ?? '';
    const what = old ? `${ff ? ' ' : '+'} ${old.slice(0, 7)}${ff ? '..' : '...'}${id.slice(0, 7)}  ${from} -> ${b}${ff ? '' : ' (forced update)'}` : `* [new branch]      ${from} -> ${b}`;
    return `To ${r.url}\n ${what}${say ? `\n${say.trim()}` : ''}${ci ? '\n' + ci : ''}`;
  },
  'rev-parse'({ r, root, args }) { if (args[0] === '--show-toplevel') return root; if (args[0] === '--abbrev-ref') return r.HEAD.ref ?? 'HEAD'; const id = resolveRev(r, args.filter((a) => a[0] !== '-')[0]); return args.includes('--short') ? id.slice(0, 7) : id; },
};

const updated = (out, n) => out || `Updated ${n} path${n === 1 ? '' : 's'} from the index`;
const NO_REMOTE = (x) => `fatal: '${x}' does not appear to be a git repository\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.`;
function checkName(n) { if (!/^[\w][\w./-]*$/.test(n) || n.endsWith('/') || n.includes('..')) fail(`fatal: '${n}' is not a valid branch name`, 128); }

function pickLike(w, root, r, args, reverse) {
  if (args[0] === '--abort') { checkoutTree(w, root, r, workTree(w, root), treeOf(r, headId(r))); r.state = null; return ''; }
  if (args[0] === '--continue') { if (r.state?.conflicts.length) fail('error: Committing is not possible because you have unmerged files.', 128); return sub.commit({ w, root, r, args: [] }); }
  requireClean(w, root, r, reverse ? 'revert' : 'cherry-pick');
  let out = '';
  for (const rev of args.filter((a) => a[0] !== '-')) {
    const id = resolveRev(r, rev, (x) => `fatal: bad revision '${x}'`);
    const c = r.objects[id];
    if (c.parents.length > 1) fail(`error: commit ${id} is a merge but no -m option was given.\nfatal: ${reverse ? 'revert' : 'cherry-pick'} failed`, 128);
    const msg = reverse ? `Revert "${c.msg}"` : c.msg;
    const conflicts = replay(w, root, r, id, { reverse, label: `${id.slice(0, 7)} (${c.msg})`, msg });
    if (conflicts) { r.state = { kind: 'pick', conflicts, msg, theirs: id }; return { out: conflicts.map((p) => `CONFLICT (content): Merge conflict in ${p}`).join('\n'), err: `error: could not ${reverse ? 'revert' : 'apply'} ${id.slice(0, 7)}... ${c.msg}`, code: 1 }; }
    out += `[${r.HEAD.ref ?? 'detached HEAD'} ${headId(r).slice(0, 7)}] ${msg}\n`;
  }
  return out;
}

export const git = {
  'diff-text': ({ a, b, an, bn }) => unified(a, b, an, bn),
  git({ w, args }) {
    if (args[0] === '-C') { const cwd = w.cwd; w.cwd = w.path(args[1]); try { return git.git({ w, args: args.slice(2) }); } finally { w.cwd = cwd; } }
    const [cmd, ...rest] = args;
    if (!cmd || cmd === 'help' || cmd === '--help') return `usage: git [-v | --version] [-h | --help] [-C <path>] <command> [<args>]\n\nCommands simulated on this site:\n   init\n   clone\n   ${Object.keys(sub).join('\n   ')}`;
    if (cmd === '--version') return 'git version 2.52.0 (simulated)';
    if (cmd === 'init') { const root = w.path(rest.filter((a) => a[0] !== '-' && a !== 'main')[0] ?? '.'); if (w.repos[root]) return `Reinitialized existing Git repository in ${root}/.git/`; initRepo(w, root); return `Initialized empty Git repository in ${root}/.git/`; }
    if (cmd === 'clone' && args.length < 2) fail('fatal: You must specify a repository to clone.', 129);
    if (cmd === 'clone') {
      const rem = w.remotes[rest[0]] ?? fail(/:\/\/|@/.test(rest[0]) ? `Cloning into '${rest[0].split('/').pop().replace(/\.git$/, '')}'...\nfatal: repository '${rest[0]}' not found` : `fatal: repository '${rest[0]}' does not exist`, 128);
      const root = w.path(rest[1] ?? rest[0].split('/').pop().replace(/\.git$/, ''));
      const r = initRepo(w, root, rest[0]);
      r.objects = structuredClone(rem.objects);
      for (const [b, id] of Object.entries(rem.heads)) r.tracking[`origin/${b}`] = id;
      r.heads.main = rem.heads.main;
      r.upstream = { main: 'origin/main' };
      checkoutTree(w, root, r, {}, treeOf(r, r.heads.main));
      return `Cloning into '${root.split('/').pop()}'...\ndone.`;
    }
    const repo = findRepo(w) ?? fail('fatal: not a git repository (or any of the parent directories): .git', 128);
    const fn = Object.hasOwn(sub, cmd) ? sub[cmd] : fail(absent(`git ${cmd}`));
    const rel = (p) => { const a = w.path(p); return a === repo.root ? '' : a.slice(repo.root.length + 1); };
    return fn({ w, ...repo, args: rest, rel });
  },
};

export { headId, treeOf, status as repoStatus, isClean, ignored };
