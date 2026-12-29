import { start, linux, git } from './foundations.js';
import { docker, kubernetes } from './containers.js';
import { aws } from './aws.js';
import { cicd, terraform, monitoring } from './delivery.js';
import { cloudTick } from '../sim/aws.js';
import { TRACKS, byId, createWorld } from '../labs/index.js';

export const START = start;
const byTrack = { linux, git, docker, kubernetes, cicd, aws, terraform, monitoring };
export const LESSONS = [...start, ...Object.values(byTrack).flat()];
export const lessonFor = (id) => LESSONS.find((l) => l.id === id);
export const trackOf = (id) => TRACKS.find((t) => t.labs.some((l) => l.id === id));

// The path: the first two starters, then for each lab its lesson and the lab itself. The incident lesson closes it.
export const PATH = [
  ...start.slice(0, 2).map((l) => ({ kind: 'learn', id: l.id, title: l.title })),
  ...TRACKS.flatMap((t) => t.labs.flatMap((l) => [{ kind: 'learn', id: l.id, title: lessonFor(l.id)?.title ?? l.title }, { kind: 'lab', id: l.id, title: l.title }])),
  { kind: 'learn', id: 'start-incident', title: start[2].title },
];

// Lessons run in the sandbox world, prepared by a few commands.
export function lessonWorld(lesson) {
  const w = createWorld(byId('sandbox'));
  if (lesson.cloud) Object.assign(w.cloud, structuredClone(lesson.cloud));
  cloudTick(w);
  for (const c of lesson.before ?? []) { const r = w.exec(c); if (r.code) throw new Error(`${lesson.id}: ${c}: ${r.err}`); }
  return w;
}
