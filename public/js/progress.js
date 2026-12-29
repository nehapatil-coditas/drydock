// Progress lives in this browser only. Everything read back in is validated, because files can be edited by hand.
export const VERSION = 1;
export const LIMITS = { bytes: 400_000, actions: 300, sessions: 6, text: 20_000 };
const KEY = 'drydock'; // The site's first name. Changing it would lose the progress people already have.

export const empty = () => ({ version: VERSION, labs: {}, sessions: {}, lessons: {} });

const int = (v, max) => (Number.isInteger(v) && v >= 0 && v <= max ? v : 0);
const cleanAction = (a) => {
  if (typeof a === 'string') return a.length <= LIMITS.text ? a : null;
  if (!a || typeof a !== 'object' || typeof a.edit !== 'string' || typeof a.content !== 'string') return null;
  if (!a.edit.startsWith('/') || a.edit.length > 300 || a.content.length > LIMITS.text) return null;
  return { edit: a.edit, content: a.content, ...(a.root === true ? { root: true } : {}), ...(typeof a.after === 'string' && a.after.length < 400 ? { after: a.after } : {}) };
};

// Returns a clean copy that keeps only known labs, known lessons and well-formed values.
export function sanitize(raw, known, lessons = []) {
  const out = empty();
  if (!raw || typeof raw !== 'object' || raw.version !== VERSION) return null;
  const ids = new Set(known);
  for (const [id, v] of Object.entries(raw.labs ?? {})) if (ids.has(id) && v && typeof v === 'object') out.labs[id] = { step: int(v.step, 50), hints: int(v.hints, 100), done: int(v.done, 8.64e15), started: int(v.started, 8.64e15) };
  for (const [id, list] of Object.entries(raw.sessions ?? {}).slice(-LIMITS.sessions)) {
    if ((!ids.has(id) && id !== 'sandbox') || !Array.isArray(list)) continue;
    const acts = list.slice(0, LIMITS.actions).map(cleanAction);
    if (!acts.includes(null)) out.sessions[id] = acts;
  }
  const taught = new Set(lessons);
  for (const [id, v] of Object.entries(raw.lessons ?? {})) if (taught.has(id) && int(v, 8.64e15)) out.lessons[id] = v;
  return out;
}

export const serialize = (p) => JSON.stringify(p, null, 2);
export function deserialize(text, known, lessons) {
  if (typeof text !== 'string' || text.length > LIMITS.bytes) return null;
  try { return sanitize(JSON.parse(text), known, lessons); } catch { return null; }
}

export class Store {
  constructor(known, storage, lessons = []) {
    this.known = known;
    this.lessons = lessons;
    this.storage = storage;
    this.saved = true;
    let text = null;
    try { text = storage?.getItem(KEY); } catch { this.saved = false; }
    this.data = (text && deserialize(text, known, lessons)) || empty();
  }
  lab(id) { return (this.data.labs[id] ??= { step: 0, hints: 0, done: 0, started: 0 }); }
  isDone(id) { return !!this.data.labs[id]?.done; }
  learned(id) { return !!this.data.lessons[id]; }
  learn(id) { this.data.lessons[id] ??= Date.now(); this.save(); }
  session(id) { return this.data.sessions[id] ?? []; }
  setSession(id, acts) {
    const s = this.data.sessions;
    delete s[id];
    if (acts.length) s[id] = acts.slice(0, LIMITS.actions);
    for (const k of Object.keys(s).slice(0, -LIMITS.sessions)) delete s[k];
    this.save();
  }
  save() { try { this.storage?.setItem(KEY, JSON.stringify(this.data)); this.saved = !!this.storage; } catch { this.saved = false; } }
  replace(data) { this.data = data; this.save(); }
}
