// In-memory filesystem. Nodes live in a flat map of absolute path to node so a world stays JSON-serializable.

export class CmdError extends Error {
  constructor(message, code = 1) { super(message); this.code = code; }
}

export function resolvePath(p, cwd = '/') {
  const parts = (p.startsWith('/') ? p : `${cwd}/${p}`).split('/');
  const out = [];
  for (const s of parts) {
    if (!s || s === '.') continue;
    if (s === '..') out.pop();
    else out.push(s);
  }
  return '/' + out.join('/');
}

export const dirname = (p) => p.slice(0, p.lastIndexOf('/')) || '/';
export const basename = (p) => p.slice(p.lastIndexOf('/') + 1);

export function globToRe(g) {
  const plain = (s) => s.replace(/[.+^${}()|\\[\]]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]');
  // A set such as [a-z] or [!0-9]. Brackets that do not form a set are ordinary characters.
  const src = g.split(/(\[!?[^\]/]+\])/).map((s, i) => (i % 2 ? `[${s.slice(1, -1).replace(/^!/, '^').replace(/[\\[]/g, '\\$&')}]` : plain(s))).join('');
  try { return new RegExp(`^${src}$`); } catch { return new RegExp(`^${plain(g)}$`); }
}

export class VFS {
  constructor(nodes) {
    this.nodes = nodes ?? { '/': { t: 'd', m: 0o755, o: 'root' } };
    this.user = 'root';
    this.freeBytes = null; // set by the world to enforce disk capacity
  }

  // spec: { '/path': 'content' | { c, m, o, s } | null for a directory }
  seed(spec, owner = 'root') {
    for (const [p, v] of Object.entries(spec)) {
      this.mkdirp(dirname(p), owner);
      if (v === null) this.mkdirp(p, owner);
      else if (typeof v === 'string') this.nodes[p] = { t: 'f', c: v, m: 0o644, o: owner };
      else this.nodes[p] = { t: v.d ? 'd' : 'f', m: v.d ? 0o755 : 0o644, o: owner, ...(v.d ? {} : { c: '' }), ...v };
    }
    return this;
  }

  mkdirp(p, owner = this.user) {
    let cur = '';
    for (const s of p.split('/').filter(Boolean)) {
      cur += '/' + s;
      const n = this.nodes[cur];
      if (n && n.t !== 'd') throw new CmdError(`${cur}: Not a directory`);
      if (!n) this.nodes[cur] = { t: 'd', m: 0o755, o: owner };
    }
  }

  get(p) { return this.nodes[p]; }
  exists(p) { return !!this.nodes[p]; }
  isDir(p) { return this.nodes[p]?.t === 'd'; }
  size(p) { const n = this.nodes[p]; return n?.t === 'f' ? n.s ?? n.c.length : 4096; }

  list(p) {
    const pre = p === '/' ? '/' : p + '/';
    return Object.keys(this.nodes).filter((k) => k !== '/' && k.startsWith(pre) && !k.slice(pre.length).includes('/')).map(basename).sort();
  }

  walk(p) {
    const pre = p === '/' ? '/' : p + '/';
    return Object.keys(this.nodes).filter((k) => k === p || k.startsWith(pre)).sort();
  }

  can(p, bit) {
    if (this.user === 'root') return true;
    const n = this.nodes[p];
    if (!n) return false;
    const shift = n.o === this.user ? 6 : n.g === this.user ? 3 : 0;
    return !!((n.m >> shift) & bit);
  }

  read(p) {
    const n = this.nodes[p];
    if (!n) throw new CmdError(`${p}: No such file or directory`);
    if (n.t === 'd') throw new CmdError(`${p}: Is a directory`);
    if (!this.can(p, 4)) throw new CmdError(`${p}: Permission denied`);
    return n.c;
  }

  write(p, c, append = false) {
    const n = this.nodes[p];
    const parent = dirname(p);
    if (n?.t === 'd') throw new CmdError(`${p}: Is a directory`);
    if (!n && !this.isDir(parent)) throw new CmdError(`${p}: No such file or directory`);
    if (n ? !this.can(p, 2) : !this.can(parent, 2)) throw new CmdError(`${p}: Permission denied`);
    if (c.length && this.freeBytes && this.freeBytes() < c.length) throw new CmdError(`${p}: No space left on device`);
    if (n) {
      n.c = append ? n.c + c : c;
      if (append && n.s != null) n.s += c.length;
      else delete n.s;
    } else this.nodes[p] = { t: 'f', c, m: 0o644, o: this.user };
  }

  mkdir(p, parents) {
    if (this.nodes[p]) { if (parents && this.isDir(p)) return; throw new CmdError(`cannot create directory '${p}': File exists`); }
    if (!parents && !this.isDir(dirname(p))) throw new CmdError(`cannot create directory '${p}': No such file or directory`);
    let near = dirname(p);
    while (!this.nodes[near]) near = dirname(near);
    if (!this.can(near, 2)) throw new CmdError(`cannot create directory '${p}': Permission denied`);
    this.mkdirp(p);
  }

  remove(p) {
    if (!this.can(dirname(p), 2)) throw new CmdError(`cannot remove '${p}': Permission denied`);
    for (const k of this.walk(p)) if (k !== '/') delete this.nodes[k];
  }

  copy(from, to, move) {
    if (!this.nodes[from]) throw new CmdError(`cannot stat '${from}': No such file or directory`);
    if (this.isDir(to)) to = resolvePath(basename(from), to);
    if (!this.isDir(dirname(to))) throw new CmdError(`cannot create '${to}': No such file or directory`);
    if (!this.can(dirname(to), 2)) throw new CmdError(`cannot create '${to}': Permission denied`);
    if (to === from) throw new CmdError(`'${from}' and '${to}' are the same file`);
    for (const k of this.walk(from)) {
      const n = this.nodes[k];
      if (!this.can(k, 4)) throw new CmdError(`cannot open '${k}': Permission denied`);
      this.nodes[to + k.slice(from.length)] = move ? n : { ...n, o: this.user };
      if (move) delete this.nodes[k];
    }
  }

  glob(pattern, cwd) {
    const abs = pattern.startsWith('/');
    const segs = pattern.split('/').filter(Boolean);
    let cur = [abs ? '/' : cwd];
    for (const s of segs) {
      const re = globToRe(s);
      cur = cur.flatMap((d) => /[*?[]/.test(s)
        ? this.list(d).filter((n) => (s.startsWith('.') || !n.startsWith('.')) && re.test(n)).map((n) => resolvePath(n, d))
        : this.exists(resolvePath(s, d)) ? [resolvePath(s, d)] : []);
    }
    const strip = cwd === '/' ? 1 : cwd.length + 1;
    return cur.map((p) => (abs ? p : p.slice(strip)));
  }
}
